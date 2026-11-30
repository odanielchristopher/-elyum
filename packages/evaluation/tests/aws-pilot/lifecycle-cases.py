"""No AWS calls: exercise controller and guest finalization failure boundaries."""
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[2] / 'scripts/aws-pilot'
sys.path.insert(0,str(HERE))
def module(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + '.py'))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value
ctl = module('pilotctl')
finish = module('finalize')

class FakeControl(ctl.Control):
    def __init__(self, directory):
        Path(directory, 'pilot-spec.json').write_text(json.dumps({'id': 'e3p-test', 'bucket': 'fake', 'prefix': 'pilot/test', 'plannedExecutions': 44}))
        super().__init__(directory)
        self.alive = False
        self.denied = False
        self.calls = []
    def aws(self, *args, optional=False):
        self.calls.append(args)
        service, operation = args[:2]
        if self.denied and operation == 'describe-volumes': raise RuntimeError('AccessDenied')
        if operation == 'describe-instances':
            if self.alive: return {'Reservations': [{'Instances': [{'InstanceId': 'i-test', 'State': {'Name': 'running'}, 'Placement': {'AvailabilityZone': 'test'}, 'LaunchTime': ctl.now(), 'BlockDeviceMappings': [{'Ebs': {'VolumeId': 'vol-test'}}]}]}]}
            return {'Reservations': []}
        if operation == 'terminate-instances': self.alive = False; return {}
        if operation == 'describe-volumes': return None if optional else {'Volumes': []}
        if operation == 'describe-security-groups': return None if optional else {'SecurityGroups': []}
        if optional: return None
        return {}
    def verify_launch_templates(self): pass
    def prepare_resources(self):
        self.alive = True
        raise RuntimeError('Lost provisioning response after instance creation')
    def put_json(self, *args): raise RuntimeError('Simulated upload incomplete')

class Lifecycle(unittest.TestCase):
    def test_required_persistent_service_blocks_foreground_aws_provisioning(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.spec['controllerProtection']={'persistence':{'required':True}}
            with patch('persistent.verify_service',side_effect=RuntimeError('No persistent service')),self.assertRaisesRegex(RuntimeError,'No persistent service'):
                control.run()
            self.assertEqual(control.calls,[]);self.assertFalse(control.alive)

    def test_official_mode_cannot_provision_without_reviewed_package_and_approval(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.spec['mode']='collect'
            with self.assertRaises(subprocess.CalledProcessError): control.run()
            self.assertEqual(control.calls,[]);self.assertFalse(control.alive)

    def test_required_local_inhibitor_blocks_aws_resources_before_run(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.spec['controllerProtection']={'required':True}
            with patch('monitored.verify_inhibitor',side_effect=RuntimeError('No inhibitor')),self.assertRaisesRegex(RuntimeError,'No inhibitor'):
                control.run()
            self.assertEqual(control.state['state'],'PREPARED');self.assertEqual(control.calls,[]);self.assertFalse(control.alive)
    def test_bootstrap_trap_requests_shutdown_when_finalizer_itself_fails(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            finalizer = root / 'fail.py'
            finalizer.write_text('raise SystemExit(1)')
            shutdown = root / 'shutdown'
            shutdown.write_text('#!/bin/bash\necho called >"$SHUTDOWN_MARKER"\n')
            shutdown.chmod(0o755)
            source = (HERE / 'bootstrap.sh').read_text()
            block = source[source.index('finish() {'):source.index('apt-get update')]
            block = block.replace('/usr/bin/python3 /var/lib/elyum-pilot/finalize.py', '/usr/bin/python3 ' + str(finalizer)).replace('/sbin/shutdown', str(shutdown))
            script = 'set -Eeuo pipefail\nBUCKET=fake PREFIX=fake PILOT_ID=fake STAGE=pilot\n' + block + '\nfalse\n'
            result = subprocess.run(['bash', '-c', script], env={**os.environ, 'SHUTDOWN_MARKER': str(root / 'marker')}, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertTrue((root / 'marker').exists(), result.stderr)

    def test_partially_removed_iam_sg_and_scheduler_are_verified_and_repeatable(self):
        with tempfile.TemporaryDirectory() as root:
            control = FakeControl(root)
            resources = {'role', 'profile', 'sg', 'group'}
            original = control.aws
            def aws(*args, optional=False):
                op = args[1]
                if op == 'get-role' and 'role' in resources: return {'Role': {'Tags': [{'Key': 'ElyumPilotId', 'Value': 'e3p-test'}]}}
                if op == 'delete-role': resources.discard('role');return {}
                if op == 'get-instance-profile' and 'profile' in resources: return {'InstanceProfile': {'Roles': []}}
                if op == 'delete-instance-profile': resources.discard('profile');return {}
                if op == 'get-schedule-group' and 'group' in resources: return {'State': 'ACTIVE'}
                if op == 'delete-schedule-group': resources.discard('group');return {}
                if op == 'describe-security-groups' and 'sg' in resources: return {'SecurityGroups': [{'GroupId': 'sg-test'}]}
                if op == 'delete-security-group': resources.discard('sg');return {}
                return original(*args, optional=optional)
            control.aws = aws
            control.cleanup();control.cleanup()
            self.assertEqual(resources, set())
            self.assertTrue(control.state['temporaryResourcesRemoved'])
            self.assertEqual(control.state['cleanupErrors'], [])

    def test_empty_describe_and_repeated_cleanup(self):
        with tempfile.TemporaryDirectory() as root:
            control = FakeControl(root)
            control.state['instances'] = [{'id': 'i-gone', 'volumes': ['vol-gone']}]
            self.assertEqual(control.observe(control.state['instances'][0])['State']['Name'], 'absent')
            control.cleanup(); count = len(control.calls); control.cleanup()
            self.assertTrue(control.state['temporaryResourcesRemoved'])
            self.assertEqual(control.state['cleanupErrors'], [])
            self.assertGreater(len(control.calls), count)
    def test_expired_absent_instance_skips_terminate_and_waiter(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.state['instances']=[{'id':'i-expired','volumes':['vol-gone']}]
            original=control.aws
            def aws(*args,**kwargs):
                if args[:2]==('ec2','wait'):raise AssertionError('AWS waiter cannot confirm an expired instance')
                if args[:2]==('ec2','terminate-instances'):raise AssertionError('Absent instances must not be terminated again')
                return original(*args,**kwargs)
            control.aws=aws;control.cleanup();control.cleanup()
            self.assertTrue(control.state['temporaryResourcesRemoved']);self.assertEqual(control.state['cleanupErrors'],[])
    def test_partial_provisioning_discovers_and_terminates_unknown_instance(self):
        with tempfile.TemporaryDirectory() as root:
            control = FakeControl(root)
            control.run()
            self.assertEqual(control.state['state'], 'FAILED')
            self.assertFalse(control.alive)
            self.assertTrue(control.state['temporaryResourcesRemoved'])
            self.assertEqual(control.state['instances'][0]['id'], 'i-test')
    def test_upload_failure_does_not_bypass_cleanup(self):
        with tempfile.TemporaryDirectory() as root:
            control = FakeControl(root)
            control.state['bucketCreated'] = True
            control.run()
            self.assertTrue(control.state['temporaryResourcesRemoved'])
            self.assertIn('upload incomplete', control.state['publicationError'])
    def test_final_state_explicitly_marks_missing_measurement_terminal(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.state['bucketCreated']=True;published={}
            def put(name,data):published[name]=data;return {'key':name}
            control.put_json=put;control.upload=lambda file,key:{'key':key}
            control.run()
            final=published['control/final-state.json']
            self.assertIsNone(final['measurementTerminal'])
            self.assertFalse(final['measurementTerminalProduced'])
            self.assertEqual(final['measurementTerminalStatus']['status'],'NOT_PRODUCED')
            self.assertNotIn('terminal.json',published)
            self.assertTrue(final['temporaryResourcesRemoved'])
    def test_unavailable_terminal_is_unverified_not_published(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.state['bucketCreated']=True;published={}
            def put(name,data):published[name]=data;return {'key':name}
            def download(*args,**kw):raise RuntimeError('Transport exhausted')
            control.put_json=put;control.upload=lambda file,key:{'key':key};control.download=download
            control.run();final=published['control/final-state.json']
            self.assertIsNone(final['measurementTerminal']);self.assertIsNone(final['measurementTerminalProduced'])
            self.assertEqual(final['measurementTerminalStatus']['status'],'UNVERIFIED')
    def test_previously_successful_guest_cannot_hide_missing_final_terminal(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.state['bucketCreated']=True;published={};seen=[]
            control.prepare_resources=lambda:None
            control.launch=lambda kind:{'kind':kind,'id':'i-test','deadlineAt':'2026-01-01T00:00:00+00:00'}
            control.wait=lambda entry:None
            manifest=b'{}'
            def download(key,local,optional=False):
                if key.endswith('/terminal.json'):
                    seen.append(key)
                    if len(seen)>1:return None
                    return {'delivery':'S3_VERIFIED','artifactRole':'FINAL_CAMPAIGN_PUBLICATION','state':'SUCCEEDED','manifestSha256':hashlib.sha256(manifest).hexdigest()}
                if key.endswith('/manifest.json'):Path(local).write_bytes(manifest);return {}
                return {'errors':[],'shutdown':'ACCEPTED_BY_OS','processesStopped':True}
            def put(name,data):published[name]=data;return {'key':name}
            control.download=download;control.put_json=put;control.upload=lambda file,key:{'key':key};control.run()
            self.assertEqual(published['control/final-state.json']['state'],'FAILED')
            self.assertFalse(published['control/final-state.json']['measurementTerminalProduced'])
    def test_error_report_upload_failure_still_cleans_and_publishes_final_state(self):
        with tempfile.TemporaryDirectory() as root:
            control=FakeControl(root);control.state['bucketCreated']=True;published={}
            def put(name,data):published[name]=data;return {'key':name}
            def upload(file,key):
                if key.endswith('/summary.md'):raise RuntimeError('Error report transport exhausted')
                return {'key':key}
            control.put_json=put;control.upload=upload;control.run()
            self.assertFalse(control.alive);self.assertTrue(control.state['temporaryResourcesRemoved'])
            self.assertIn('Error report transport exhausted',control.state['publicationError'])
            self.assertEqual(published['control/final-state.json']['state'],'FAILED')
    def test_access_denied_is_not_treated_as_absence(self):
        with tempfile.TemporaryDirectory() as root:
            control = FakeControl(root); control.denied = True
            control.cleanup()
            self.assertFalse(control.state['temporaryResourcesRemoved'])
            self.assertTrue(control.state['cleanupErrors'])
            self.assertFalse(any(c[0] == 'scheduler' and c[1].startswith('delete') for c in control.calls))
    def test_sigterm_controller_reaches_finally_cleanup(self):
        with tempfile.TemporaryDirectory() as root:
            FakeControl(root)
            code = """
import importlib.util, pathlib, sys, time
sys.path.insert(0,str(pathlib.Path(sys.argv[1]).parent));spec=importlib.util.spec_from_file_location('pilotctl',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def prepare(self):
 pathlib.Path(self.directory,'ready').write_text('ready');time.sleep(3600)
def aws(self,*args,**kw):
 if kw.get('optional'):return None
 return {'Reservations':[],'Volumes':[],'SecurityGroups':[]}
m.Control.verify_launch_templates=lambda self:None;m.Control.prepare_resources=prepare;m.Control.aws=aws
sys.argv=['pilotctl','run','--directory',sys.argv[2]];sys.exit(m.main())
"""
            process = subprocess.Popen([sys.executable, '-c', code, str(HERE / 'pilotctl.py'), root], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                deadline = time.monotonic() + 5
                while not Path(root, 'ready').exists():
                    if time.monotonic() > deadline: self.fail('Controller did not start')
                    time.sleep(.01)
                process.send_signal(signal.SIGTERM)
                stdout, stderr = process.communicate(timeout=10)
                state = json.loads(Path(root, 'resources.json').read_text())
                self.assertEqual(state['state'], 'INCOMPLETE', stdout + stderr)
                self.assertTrue(state['temporaryResourcesRemoved'])
            finally:
                if process.poll() is None: process.kill();process.wait()

class FakeGuest:
    def __init__(self, corrupt=False, unavailable=False):
        self.objects = {}; self.calls = []; self.corrupt = corrupt; self.unavailable = unavailable
    def __call__(self, args):
        self.calls.append(args)
        if args[0].endswith('shutdown'): return 'Shutdown scheduled'
        if args[0].endswith('systemctl'):
            return 'MainPID=0\nActiveState=inactive\nSubState=dead' if 'show' in args else ''
        if self.unavailable: raise RuntimeError('S3 unavailable')
        operation = next(x for x in ['put-object', 'get-object', 'head-object'] if x in args)
        key = args[args.index('--key') + 1]
        if operation == 'put-object': self.objects[key] = Path(args[args.index('--body') + 1]).read_bytes()
        if key not in self.objects: raise RuntimeError('NoSuchKey')
        data = self.objects[key]
        if operation == 'get-object': Path(args[-1]).write_bytes(data)
        return json.dumps({'ChecksumSHA256': 'wrong' if self.corrupt else base64.b64encode(hashlib.sha256(data).digest()).decode(), 'ContentLength': len(data), 'VersionId': 'fake'})

class Finalizer(unittest.TestCase):
    def test_unloaded_transient_unit_does_not_require_stop(self):
        with tempfile.TemporaryDirectory() as root:
            fake = FakeGuest()
            finish.finalize(root, 'fake', 'pilot/test', 'e3p-test', 1, 'pilot', run=fake, log='/missing')
            self.assertFalse(any('stop' in c for c in fake.calls))
            self.assertTrue(any('show' in c for c in fake.calls))
    def test_active_process_group_is_stopped_and_rechecked(self):
        with tempfile.TemporaryDirectory() as root:
            fake = FakeGuest(); seen = []
            def run(args):
                if 'show' in args:
                    seen.append(args)
                    if len(seen) == 1: return 'MainPID=123\nActiveState=active\nSubState=running'
                return fake(args)
            result = finish.finalize(root, 'fake', 'pilot/test', 'e3p-test', 1, 'pilot', run=run, log='/missing')
            self.assertEqual(len(seen), 2)
            self.assertTrue(result['processesStopped'])
            self.assertTrue(any('stop' in c for c in fake.calls))
    def test_guest_failure_preserves_partial_data_and_still_requests_absolute_shutdown(self):
        with tempfile.TemporaryDirectory() as root:
            fake = FakeGuest()
            result = finish.finalize(root, 'fake', 'pilot/test', 'e3p-test', 1, 'pilot', run=fake, log='/missing')
            self.assertEqual(result['state'], 'FAILED')
            self.assertEqual(result['shutdown'], 'ACCEPTED_BY_OS')
            self.assertIn('pilot/test/emergency/raw.tar.gz', fake.objects)
            self.assertIn('pilot/test/control/guest-finalization.json', fake.objects)
            self.assertTrue(any(c[:2] == ['/sbin/shutdown', '-h'] for c in fake.calls))
    def test_incomplete_upload_cannot_publish_success_and_cannot_block_shutdown(self):
        for kwargs in [{'corrupt': True}, {'unavailable': True}]:
            with self.subTest(kwargs=kwargs), tempfile.TemporaryDirectory() as root:
                fake = FakeGuest(**kwargs)
                result = finish.finalize(root, 'fake', 'pilot/test', 'e3p-test', 0, 'pilot', run=fake, log='/missing')
                self.assertEqual(result['state'], 'FAILED')
                self.assertEqual(result['shutdown'], 'ACCEPTED_BY_OS')
                self.assertTrue(result['errors'])
                self.assertNotIn('pilot/test/terminal.json', fake.objects)
    def test_verified_success_checks_manifest_and_stops_process_group(self):
        with tempfile.TemporaryDirectory() as root:
            fake = FakeGuest()
            manifest = b'{"files":[]}'
            fake.objects['pilot/test/manifest.json'] = manifest
            fake.objects['pilot/test/terminal.json'] = json.dumps({'id': 'e3p-test', 'state': 'SUCCEEDED', 'delivery': 'S3_VERIFIED', 'manifestSha256': hashlib.sha256(manifest).hexdigest()}).encode()
            result = finish.finalize(root, 'fake', 'pilot/test', 'e3p-test', 0, 'pilot', run=fake, log='/missing')
            self.assertEqual(result['state'], 'SUCCEEDED')
            self.assertTrue(result['processesStopped'])
            self.assertEqual(result['errors'], [])
            self.assertEqual(result['shutdown'], 'ACCEPTED_BY_OS')

if __name__ == '__main__': unittest.main()

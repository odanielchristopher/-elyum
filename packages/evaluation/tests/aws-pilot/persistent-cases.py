"""Local supervision contracts: no AWS SDK/CLI or real system settings are used."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[2] / 'scripts/aws-pilot'
sys.path.insert(0, str(HERE))
import persistent as m

SERVICE = 'ActiveState=active\nInvocationID=fixture\nRestart=no\nKillMode=mixed\nSlice=background.slice\nRuntimeMaxUSec=12h\nTimeoutStopUSec=15min'

class Persistent(unittest.TestCase):
    def test_plan_is_detached_bounded_and_has_no_credentials_or_campaign_restart(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {'AWS_SECRET_ACCESS_KEY':'TEST_SECRET_ONLY'}):
            plan = m.plan(folder, probe=True)
            text = ' '.join(plan['command'])
            for flag in ['--user','--service-type=exec','Restart=no','KillMode=mixed','RuntimeMaxSec=43200','TimeoutStopSec=900','StandardInput=null','StandardOutput=append:']: self.assertIn(flag,text)
            for flag in ['--wait','--pty','--pipe','--scope','TEST_SECRET_ONLY','AWS_SECRET_ACCESS_KEY']: self.assertNotIn(flag,text)
            self.assertIn('--probe',plan['command'])
    def test_configuration_restores_original_linger_without_disabling_preexisting_linger(self):
        for previous in [False,True]:
            with self.subTest(previous=previous), tempfile.TemporaryDirectory() as folder:
                with patch.object(m,'lingering',side_effect=[previous,True]),patch.object(m,'execute') as execute:
                    m.configure(folder)
                    self.assertEqual(execute.call_count,0 if previous else 1)
                with patch.object(m,'lingering',return_value=previous),patch.object(m,'service_status',return_value='ActiveState=inactive'),patch.object(m,'execute') as execute:
                    state=m.deconfigure(folder);self.assertTrue(state['restored'])
                    self.assertEqual(execute.call_count,0 if previous else 1)
    def test_failed_configuration_preserves_initial_state_for_recovery(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'lingering',return_value=False),patch.object(m,'execute',side_effect=RuntimeError('Authorization denied')):
            with self.assertRaisesRegex(RuntimeError,'Authorization'):m.configure(folder)
            self.assertFalse(json.loads(Path(folder,'local-host.json').read_text())['lingerWasEnabled'])
    def test_deconfigure_is_idempotent_and_refuses_active_controller(self):
        with tempfile.TemporaryDirectory() as folder:
            m.save(Path(folder,'local-host.json'),{'uid':os.getuid(),'lingerWasEnabled':False,'restored':False})
            with patch.object(m,'service_status',return_value='ActiveState=active'),self.assertRaisesRegex(RuntimeError,'still active'):m.deconfigure(folder)
            with patch.object(m,'service_status',return_value='ActiveState=inactive'),patch.object(m,'lingering',return_value=False),patch.object(m,'execute') as execute:
                m.deconfigure(folder);m.deconfigure(folder);self.assertEqual(execute.call_count,1)
    def test_start_without_linger_cannot_import_or_invoke_controller(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'lingering',return_value=False),patch.object(m,'execute') as execute:
            with self.assertRaisesRegex(RuntimeError,'Configure local linger'):m.start(folder)
            execute.assert_not_called()
    def test_uncertain_start_is_recorded_and_never_restarted(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'lingering',return_value=True),patch.object(m,'execute',side_effect=RuntimeError('Lost manager response')):
            with self.assertRaises(RuntimeError):m.start(folder,probe=True)
            record=json.loads(Path(folder,'controller-service-launch.json').read_text());self.assertEqual(record['state'],'START_FAILED_UNCERTAIN')
            with self.assertRaisesRegex(RuntimeError,'already launched'):m.start(folder,probe=True)
    def test_policy_rejects_automatic_restart_and_insufficient_duration(self):
        spec={'maxVmSeconds':36000,'canaryDeadlineSeconds':240,'controllerGraceSeconds':900,'controllerProtection':{'persistence':dict(m.DEFAULT_POLICY)}}
        self.assertEqual(m.policy_for(spec),m.DEFAULT_POLICY)
        spec['maxVmSeconds']=50000
        with self.assertRaisesRegex(RuntimeError,'shorter'):m.policy_for(spec)
        spec['controllerProtection']['persistence']['restart']='always'
        with self.assertRaisesRegex(RuntimeError,'Unreviewed'):m.policy_for(spec)
    def test_service_gate_rejects_foreground_or_wrong_invocation(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'lingering',return_value=True),patch.object(m,'service_status',return_value=SERVICE),patch.dict(os.environ,{'INVOCATION_ID':'wrong'}):
            with self.assertRaisesRegex(RuntimeError,'expected persistent'):m.verify_service(folder)
    def test_service_gate_rejects_wrong_cgroup_restart_or_deadline(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'lingering',return_value=True),patch.dict(os.environ,{'INVOCATION_ID':'fixture'}):
            for bad in [SERVICE.replace('Restart=no','Restart=always'),SERVICE.replace('RuntimeMaxUSec=12h','RuntimeMaxUSec=1h')]:
                with patch.object(m,'service_status',return_value=bad),patch.object(Path,'read_text',return_value=m.unit_name(folder)):
                    with self.assertRaises(RuntimeError):m.verify_service(folder)
            with patch.object(m,'service_status',return_value=SERVICE),patch.object(Path,'read_text',return_value='session-123.scope'):
                with self.assertRaisesRegex(RuntimeError,'cgroup'):m.verify_service(folder)
    def test_stop_targets_controller_pid_without_killing_inhibitor_first(self):
        with tempfile.TemporaryDirectory() as folder:
            m.save(Path(folder,'controller-inhibitor.json'),{'controllerPid':20,'checkOnly':False})
            with patch.object(os,'getsid',return_value=10),patch.object(os,'kill') as kill,patch.object(os,'killpg') as group:
                m.signal_controller(folder,types.SimpleNamespace(pid=10));kill.assert_called_once();group.assert_not_called()
    def test_failed_service_gate_records_terminal_before_any_child_can_start(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'verify_service',side_effect=RuntimeError('Bad service')),patch.object(m.subprocess,'Popen') as popen:
            self.assertEqual(m.worker(folder,probe=True),1)
            record=json.loads(Path(folder,'controller-local-state.json').read_text());self.assertEqual(record['state'],'FAILED');self.assertIn('Bad service',record['reason']);popen.assert_not_called()
    def test_worker_records_failure_without_automatic_retry(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'verify_service'),patch.object(m.subprocess,'Popen') as popen,patch.dict(os.environ,{'INVOCATION_ID':'fixture'}):
            child=popen.return_value;child.poll.return_value=1;child.returncode=1
            self.assertEqual(m.worker(folder,probe=True),1)
            record=json.loads(Path(folder,'controller-local-state.json').read_text());self.assertEqual(record['state'],'FAILED');self.assertFalse(record['automaticRestart']);popen.assert_called_once()
    def test_explicit_stop_reaches_child_and_records_incomplete_without_retry(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(m,'verify_service'),patch.object(m.subprocess,'Popen') as popen,patch.object(m,'signal_controller') as stop,patch.dict(os.environ,{'INVOCATION_ID':'fixture'}):
            handlers={};child=popen.return_value;child.pid=12345;child.poll.side_effect=[None,None,0];child.returncode=0
            def sleep(_):handlers[m.signal.SIGTERM](m.signal.SIGTERM,None)
            with patch.object(m.signal,'signal',side_effect=lambda sig,fn:handlers.update({sig:fn})),patch.object(m.time,'sleep',side_effect=sleep):
                self.assertEqual(m.worker(folder,probe=True),1)
            record=json.loads(Path(folder,'controller-local-state.json').read_text());self.assertEqual(record['state'],'INCOMPLETE');stop.assert_called_once();popen.assert_called_once()

if __name__ == '__main__':unittest.main()

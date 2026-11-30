#!/usr/bin/env python3
"""Detached local E3 controller. No AWS resources are created by configure/plan/probe/status."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import signal
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
DEFAULT_POLICY = {'required': True, 'manager': 'user', 'runtimeMaxSeconds': 43200, 'stopTimeoutSeconds': 900, 'restart': 'no'}


def stamp(): return dt.datetime.now(dt.timezone.utc).isoformat()


def save(file, data):
    file = Path(file);file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_suffix('.tmp');temporary.write_text(json.dumps(data, indent=2) + '\n');temporary.chmod(0o600);temporary.replace(file)


def execute(command):
    return subprocess.check_output(command, text=True, stderr=subprocess.PIPE, timeout=15).strip()


def unit_name(directory):
    return 'elyum-e3-controller-' + hashlib.sha256(str(Path(directory).resolve()).encode()).hexdigest()[:16] + '.service'


def lingering():
    return execute(['loginctl', 'show-user', str(os.getuid()), '--property=Linger', '--value']) == 'yes'


def configure(directory):
    directory = Path(directory).resolve();file = directory / 'local-host.json'
    if file.exists():
        data = json.loads(file.read_text())
        if not data.get('restored'): raise RuntimeError('Local host already configured; inspect or deconfigure first')
    was_enabled = lingering()
    data = {'configuredAt': stamp(), 'uid': os.getuid(), 'lingerWasEnabled': was_enabled, 'restored': False, 'awsOperations': False}
    save(file, data)  # Save initial state before changing logind.
    if not was_enabled: execute(['loginctl', '--no-ask-password', 'enable-linger', str(os.getuid())])
    if not lingering(): raise RuntimeError('User manager does not persist after logout')
    return data


def service_status(directory):
    return execute(['systemctl', '--user', 'show', unit_name(directory), '--property=LoadState', '--property=ActiveState', '--property=SubState', '--property=MainPID', '--property=Result', '--property=ExecMainStatus', '--property=InvocationID', '--property=Slice', '--property=KillMode', '--property=Restart', '--property=RuntimeMaxUSec', '--property=TimeoutStopUSec', '--property=ControlGroup'])


def properties(text): return dict(line.split('=', 1) for line in text.splitlines() if '=' in line)


def deconfigure(directory):
    directory = Path(directory).resolve();file = directory / 'local-host.json'
    data = json.loads(file.read_text())
    if data['uid'] != os.getuid(): raise RuntimeError('Local host configuration belongs to another user')
    if properties(service_status(directory)).get('ActiveState') in ['active', 'activating', 'deactivating']:
        raise RuntimeError('Controller service is still active; refuse to change linger')
    if not data['lingerWasEnabled'] and not data.get('restored'):
        execute(['loginctl', '--no-ask-password', 'disable-linger', str(os.getuid())])
    data.update(restored=True, restoredAt=stamp(), lingerObserved=lingering());save(file, data)
    return data


def policy_for(spec):
    policy = spec.get('controllerProtection', {}).get('persistence')
    if policy != DEFAULT_POLICY: raise RuntimeError('Unreviewed local persistence policy')
    if policy['runtimeMaxSeconds'] < spec['maxVmSeconds'] + spec['canaryDeadlineSeconds'] + spec['controllerGraceSeconds'] + 1800:
        raise RuntimeError('Local controller limit is shorter than VM, observation and cleanup budget')
    return policy


def safe_environment(node=None, aws=None):
    identity = pwd.getpwuid(os.getuid())
    paths = [str(Path(file).parent) for file in [node, aws] if file]
    paths += ['/usr/local/bin', '/usr/bin', '/bin']
    values = {'HOME': identity.pw_dir, 'PATH': ':'.join(dict.fromkeys(paths)), 'LC_ALL': 'C', 'TZ': 'UTC', 'AWS_PAGER': '', 'AWS_EC2_METADATA_DISABLED': 'true', 'AWS_DEFAULT_REGION': 'us-east-1', 'XDG_RUNTIME_DIR': '/run/user/' + str(os.getuid()), 'DBUS_SESSION_BUS_ADDRESS': 'unix:path=/run/user/' + str(os.getuid()) + '/bus'}
    if aws: values['ELYUM_AWS_BINARY'] = aws
    return values


def plan(directory, probe=False, probe_seconds=10):
    directory = Path(directory).resolve()
    if re.search(r'[\n\r%]', str(directory)): raise RuntimeError('Unsupported service path')
    policy = DEFAULT_POLICY
    node = aws = None
    if not probe:
        spec = json.loads((directory / 'pilot-spec.json').read_text());policy = policy_for(spec)
        node, aws = shutil.which('node'), shutil.which('aws')
        if not node or execute([node, '--version']) != 'v24.15.0': raise RuntimeError('Controller Node 24.15.0 is required')
        if not aws or not execute([aws, '--version']).startswith('aws-cli/2.42.4 '): raise RuntimeError('Controller AWS CLI 2.42.4 is required')
    environment = safe_environment(node, aws)
    command = ['systemd-run', '--user', '--no-ask-password', '--service-type=exec', '--unit=' + unit_name(directory), '--description=Elyum E3 local controller; no automatic campaign restart', '--working-directory=' + str(ROOT), '--expand-environment=no', '--property=Slice=background.slice', '--property=KillMode=mixed', '--property=Restart=no', '--property=RuntimeMaxSec=' + str(policy['runtimeMaxSeconds']), '--property=TimeoutStopSec=' + str(policy['stopTimeoutSeconds']), '--property=StandardInput=null', '--property=StandardOutput=append:' + str(directory / 'controller-service.log'), '--property=StandardError=inherit', '--property=UMask=0077']
    for name, value in environment.items(): command.append('--setenv=' + name + '=' + value)
    command += [sys.executable, str(Path(__file__).resolve()), 'worker', '--directory', str(directory)]
    if probe: command += ['--probe', '--probe-seconds', str(probe_seconds)]
    return {'unit': unit_name(directory), 'manager': 'user', 'command': command, 'policy': policy, 'probe': probe, 'awsOperationsDuringProbe': False, 'environmentNames': sorted(environment)}


def verify_service(directory):
    if not lingering(): raise RuntimeError('Linger must be enabled before starting the persistent controller')
    values = properties(service_status(directory))
    invocation = os.environ.get('INVOCATION_ID')
    if not invocation or values.get('InvocationID') != invocation or values.get('ActiveState') != 'active':
        raise RuntimeError('Controller is not running in the expected persistent user service')
    if values.get('Restart') != 'no' or values.get('KillMode') != 'mixed' or values.get('Slice') != 'background.slice':
        raise RuntimeError('Unexpected local controller service properties')
    # The controller must remain in the service cgroup, outside a login session scope.
    cgroup = Path('/proc/self/cgroup').read_text()
    if unit_name(directory) not in cgroup: raise RuntimeError('Controller is outside the persistent service cgroup')
    spec_file = Path(directory) / 'pilot-spec.json'
    policy = policy_for(json.loads(spec_file.read_text())) if spec_file.exists() else DEFAULT_POLICY
    # The tested systemd 255 manager normalizes these frozen policy spans as below.
    if values.get('RuntimeMaxUSec') != '12h' or values.get('TimeoutStopUSec') != '15min':
        raise RuntimeError('Unexpected local controller duration limits')
    proof = {'state': 'SUCCEEDED', 'at': stamp(), 'unit': unit_name(directory), 'invocationId': invocation, 'linger': True, 'service': values, 'policy': policy, 'cgroup': cgroup.strip(), 'awsOperations': False}
    save(Path(directory) / 'controller-persistence.json', proof)
    return proof


def start(directory, probe=False, probe_seconds=10):
    directory = Path(directory).resolve()
    if not lingering(): raise RuntimeError('Configure local linger before start; no AWS operation was performed')
    marker = directory / 'controller-service-launch.json'
    if marker.exists(): raise RuntimeError('Service already launched for this directory; inspect or clean, never restart a campaign')
    if not probe:
        from pilotctl import Control
        control = Control(directory);control.check_official()
        if control.state['state'] != 'PREPARED': raise RuntimeError('Campaign is not PREPARED')
    specification = plan(directory, probe, probe_seconds)
    save(marker, {**specification, 'requestedAt': stamp(), 'state': 'START_REQUESTED'})
    try:
        execute(specification['command'])
    except Exception:
        save(marker, {**specification, 'at': stamp(), 'state': 'START_FAILED_UNCERTAIN', 'reason': 'Inspect systemd status before any manual recovery; do not restart campaign'})
        raise
    result = {**specification, 'at': stamp(), 'state': 'STARTED', 'service': properties(service_status(directory))}
    save(marker, result);return result


def signal_controller(directory, child):
    file = Path(directory) / 'controller-inhibitor.json'
    try:
        record = json.loads(file.read_text());pid = record['controllerPid']
        if not record.get('checkOnly') and os.getsid(pid) == child.pid:
            os.kill(pid, signal.SIGTERM);return
    except (FileNotFoundError, KeyError, ProcessLookupError): pass
    os.killpg(child.pid, signal.SIGTERM)


def worker(directory, probe=False, probe_seconds=10):
    directory = Path(directory).resolve()
    file = directory / 'controller-local-state.json'
    record = {'state': 'PREPARING', 'startedAt': stamp(), 'pid': os.getpid(), 'sessionId': os.getsid(0), 'unit': unit_name(directory), 'probe': probe, 'automaticRestart': False}
    save(file, record)
    stopping = False
    def interrupted(signum, frame):
        nonlocal stopping
        stopping = True
    signal.signal(signal.SIGTERM, interrupted);signal.signal(signal.SIGINT, interrupted)
    child = None
    try:
        verify_service(directory)
        record['state'] = 'RUNNING';save(file, record)
        if probe:
            # Exercise the real monitored inhibitor path, never import/run a benchmark or AWS client.
            child_command = [sys.executable, str(HERE / 'monitored.py'), '--directory', str(directory), '--probe-seconds', str(probe_seconds)]
        else:
            from pilotctl import Control
            control = Control(directory);control.check_official()
            if control.state['state'] != 'PREPARED': raise RuntimeError('Campaign cannot be restarted')
            child_command = [sys.executable, str(HERE / 'monitored.py'), '--directory', str(directory)]
        environment = safe_environment(shutil.which('node'), shutil.which('aws'))
        environment['INVOCATION_ID'] = os.environ['INVOCATION_ID']
        child = subprocess.Popen(child_command, env=environment, start_new_session=True)
        requested = False
        while child.poll() is None:
            if stopping and not requested:
                record['state'] = 'STOPPING';signal_controller(directory, child);requested = True
            record['heartbeatAt'] = stamp();record['controllerPid'] = child.pid;save(file, record)
            time.sleep(.2 if probe else 5)
        record['controllerExitCode'] = child.returncode
        record['state'] = 'INCOMPLETE' if stopping else ('SUCCEEDED' if child.returncode == 0 else 'FAILED')
    except Exception as error:
        record['state'] = 'FAILED';record['reason'] = type(error).__name__ + ': ' + str(error)
        if child and child.poll() is None:
            signal_controller(directory, child)
            try: child.wait(timeout=DEFAULT_POLICY['stopTimeoutSeconds'])
            except subprocess.TimeoutExpired: os.killpg(child.pid, signal.SIGKILL);child.wait()
    finally:
        record['endedAt'] = stamp();save(file, record)
    return 0 if record['state'] == 'SUCCEEDED' else 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['configure', 'deconfigure', 'plan', 'start', 'status', 'stop', 'worker'])
    parser.add_argument('--directory', required=True)
    parser.add_argument('--probe', action='store_true')
    parser.add_argument('--probe-seconds', type=int, default=10)
    args = parser.parse_args()
    if not 1 <= args.probe_seconds <= 60: raise RuntimeError('Probe duration must be between 1 and 60 seconds')
    if args.action == 'worker': return worker(args.directory, args.probe, args.probe_seconds)
    if args.action == 'configure': result = configure(args.directory)
    elif args.action == 'deconfigure': result = deconfigure(args.directory)
    elif args.action == 'plan': result = plan(args.directory, args.probe, args.probe_seconds)
    elif args.action == 'start': result = start(args.directory, args.probe, args.probe_seconds)
    elif args.action == 'stop':
        execute(['systemctl', '--user', '--no-block', 'stop', unit_name(args.directory)]);result = properties(service_status(args.directory))
    else:
        directory = Path(args.directory).resolve()
        result = {'service': properties(service_status(directory))}
        for name in ['controller-local-state.json', 'local-host.json']:
            file = directory / name
            result[name] = json.loads(file.read_text()) if file.exists() else None
        if result['service'].get('LoadState') == 'not-found' and (result['controller-local-state.json'] or {}).get('state') in ['RUNNING', 'PREPARING', 'STOPPING']:
            result['observation'] = 'INCOMPLETE_OR_UNVERIFIED: service absent; inspect local records and AWS checkpoints; never restart campaign automatically'

    print(json.dumps(result, indent=2));return 0


if __name__ == '__main__': sys.exit(main())

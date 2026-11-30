"""EC2 launch construction and native AWS CLI serialization contract, with no AWS calls."""
import base64
import datetime as dt
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs

from aws_trace import cli_command

HERE = Path(__file__).resolve().parent
LIMIT = 16384
CLI_VERSION = 'aws-cli/2.42.4'


def digest(data): return hashlib.sha256(data).hexdigest()


def render_script(spec, kind):
    if kind == 'canary':
        return '#!/bin/bash\nset -eu\nsystemd-run --unit=elyum-canary-local-limit --on-active=15m /sbin/shutdown -h now\necho "ELYUM DEADLINE CANARY: no application load"\nnohup sleep 900 >/dev/null 2>&1 &\n'
    if kind != 'benchmark': raise ValueError('Unknown launch kind')
    support = io.BytesIO()
    with gzip.GzipFile(fileobj=support, mode='wb', mtime=0) as zipped:
        with tarfile.open(fileobj=zipped, mode='w') as archive:
            for name in ['finalize.py', 'aws_trace.py']:
                data = (HERE / name).read_bytes(); entry = tarfile.TarInfo(name); entry.size = len(data); entry.mode = 0o600; archive.addfile(entry, io.BytesIO(data))
    return (HERE / 'bootstrap.sh').read_text().replace('__LOCAL_LIMIT_SECONDS__', str(spec.get('guestShutdownSeconds', 10200))).replace('__SERVICE_LIMIT_SECONDS__', str(spec.get('serviceMaxSeconds', 9000))).replace('__SNAP_HOLD_SECONDS__', str(spec['maxVmSeconds'] if 'maxVmSeconds' in spec else 10800)).replace('__BUCKET__', spec['bucket']).replace('__PREFIX__', spec['prefix']).replace('__CODE_SHA__', spec['codeSha']).replace('__ID__', spec['id']).replace('__AWSCLI_SHA256__', spec['assets']['awscli']['sha256']).replace('__SUPPORT_BASE64__', base64.b64encode(support.getvalue()).decode())


def build_launch_request(spec, kind, script, security_group, profile):
    # RunInstances' botocore handler encodes this text. Do not pre-encode it.
    request = {'ImageId': spec['ami'], 'InstanceType': 'c6i.xlarge', 'MinCount': 1, 'MaxCount': 1, 'ClientToken': spec['id'] + '-' + kind, 'NetworkInterfaces': [{'DeviceIndex': 0, 'SubnetId': spec['subnet'], 'AssociatePublicIpAddress': True, 'Groups': [security_group]}], 'BlockDeviceMappings': [{'DeviceName': '/dev/sda1', 'Ebs': {'VolumeSize': 20, 'VolumeType': 'gp3', 'Iops': 3000, 'Throughput': 125, 'Encrypted': True, 'DeleteOnTermination': True}}], 'MetadataOptions': {'HttpEndpoint': 'enabled', 'HttpTokens': 'required', 'HttpPutResponseHopLimit': 1}, 'InstanceInitiatedShutdownBehavior': 'terminate', 'DisableApiTermination': False, 'Monitoring': {'Enabled': False}, 'UserData': script, 'TagSpecifications': [{'ResourceType': resource, 'Tags': [{'Key': 'ElyumPilotId', 'Value': spec['id']}, {'Key': 'Name', 'Value': spec['id'] + '-' + kind}, {'Key': 'Report', 'Value': f's3://{spec["bucket"]}/{spec["prefix"]}/summary.md'}]} for resource in ['instance', 'volume']]}
    if kind == 'benchmark': request['IamInstanceProfile'] = {'Name': profile}
    return request


def launch_arguments(request_file):
    return ['ec2', 'run-instances', '--cli-input-json', 'file://' + str(Path(request_file).resolve())]


def validate_serialization(request_file, expected, report_file, profile=None):
    """Send the production CLI construction to localhost, unsigned/dry-run, and compare bytes."""
    request_file = Path(request_file).resolve(); expected = expected.encode() if isinstance(expected, str) else expected
    request_hash = digest(request_file.read_bytes())
    report = {'state': 'FAILED', 'startedAt': dt.datetime.now(dt.timezone.utc).isoformat(), 'offlineOnly': True, 'awsEndpointContacted': False, 'requestSha256': request_hash, 'requestFile': str(request_file), 'expectedBytes': len(expected), 'expectedSha256': digest(expected), 'apiDecodedLimitBytes': LIMIT}
    observations = []
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            fields = parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())
            try:
                encoded = fields['UserData'][0]; decoded = base64.b64decode(encoded, validate=True)
                observations.append({'action': fields.get('Action'), 'dryRun': fields.get('DryRun'), 'wireUserDataCharacters': len(encoded), 'observedDecodedBytes': len(decoded), 'observedDecodedSha256': digest(decoded), 'bytesMatch': decoded == expected, 'withinApiLimit': len(decoded) <= LIMIT, 'authorizationHeaderPresent': bool(self.headers.get('Authorization')), 'securityTokenHeaderPresent': bool(self.headers.get('X-Amz-Security-Token'))})
            except (KeyError, ValueError) as error: observations.append({'parseError': type(error).__name__})
            body = b'<Response><Errors><Error><Code>OfflineSerializationProbe</Code><Message>Local contract test only</Message></Error></Errors></Response>'
            self.send_response(400);self.send_header('Content-Type','text/xml');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        def log_message(self, *args): pass
    server = None; worker = None
    try:
        binary = os.environ.get('ELYUM_AWS_BINARY', 'aws')
        version = subprocess.check_output([binary, '--version'], text=True, timeout=5).strip();report['cliVersion'] = version
        if not version.startswith(CLI_VERSION + ' '): raise RuntimeError('Pinned AWS CLI version mismatch')
        server = HTTPServer(('127.0.0.1', 0), Handler)
        worker = threading.Thread(target=server.serve_forever, daemon=True);worker.start()
        # Only endpoint/auth/dry-run differ from the actual call; JSON and shared globals are identical.
        command = cli_command(launch_arguments(request_file), profile=profile) + ['--endpoint-url', 'http://127.0.0.1:' + str(server.server_port), '--no-sign-request', '--dry-run']
        report['command'] = command
        result = subprocess.run(command, capture_output=True, text=True, timeout=20, env={**os.environ, 'AWS_MAX_ATTEMPTS':'1', 'AWS_EC2_METADATA_DISABLED':'true', 'AWS_PAGER':'', 'NO_PROXY':'127.0.0.1,localhost'})
        report['cliReturncode'] = result.returncode
        report['base64HandlerObserved'] = 'base64_encode_user_data' in result.stderr
        report['observations'] = observations
        if len(observations) != 1: raise RuntimeError('Expected exactly one local serialization request')
        observed = observations[0]
        if observed.get('authorizationHeaderPresent') or observed.get('securityTokenHeaderPresent'): raise RuntimeError('Offline request unexpectedly contained authentication')
        if observed.get('action') != ['RunInstances'] or observed.get('dryRun') != ['true']: raise RuntimeError('Invalid offline launch contract')
        if not observed.get('bytesMatch'): raise RuntimeError('UserData differs after a single decode (possible double encoding)')
        if not observed.get('withinApiLimit'): raise RuntimeError('Serialized UserData exceeds the API decoded-byte limit')
        if digest(request_file.read_bytes()) != request_hash: raise RuntimeError('Launch JSON changed during verification')
        report['state'] = 'SUCCEEDED'
    except Exception as error:
        report['error'] = type(error).__name__ + ': ' + str(error)
        raise
    finally:
        if server: server.shutdown();server.server_close()
        if worker: worker.join(timeout=2)
        report['endedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
        Path(report_file).parent.mkdir(parents=True, exist_ok=True);Path(report_file).write_text(json.dumps(report, indent=2) + '\n')
    return report

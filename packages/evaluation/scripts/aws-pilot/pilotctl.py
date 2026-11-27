#!/usr/bin/env python3
"""AWS CLI control plane for one pilot campaign. Never invokes official collection."""
import argparse
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import sys
import time

REGION = 'us-east-1'
ROOT = Path(__file__).resolve().parents[4]
HERE = Path(__file__).resolve().parent


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def save(file, obj):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_suffix('.tmp')
    temporary.write_text(json.dumps(obj, indent=2) + '\n')
    temporary.replace(file)


class Control:
    def __init__(self, directory):
        self.directory = Path(directory).resolve()
        self.file = self.directory / 'resources.json'
        self.spec = json.loads((self.directory / 'pilot-spec.json').read_text())
        self.state = json.loads(self.file.read_text()) if self.file.exists() else {'id': self.spec['id'], 'state': 'PREPARED', 'instances': [], 'schedules': [], 'createdAt': now()}
        self.directory.mkdir(parents=True, exist_ok=True)

    def record(self):
        save(self.file, self.state)

    def aws(self, *args, optional=False):
        command = ['aws', '--region', REGION, '--no-cli-pager', '--output', 'json', *args]
        result = subprocess.run(command, capture_output=True, text=True, timeout=120)
        with (self.directory / 'operations.jsonl').open('a') as log:
            log.write(json.dumps({'at': now(), 'command': command, 'returncode': result.returncode, 'stderr': result.stderr}) + '\n')
        if result.returncode:
            if optional and ('NoSuchEntity' in result.stderr or 'ResourceNotFoundException' in result.stderr or 'NoSuchKey' in result.stderr or '(404)' in result.stderr):
                return None
            raise RuntimeError(result.stderr.strip())
        return json.loads(result.stdout) if result.stdout.strip() else {}

    def document(self, name, data):
        file = self.directory / name
        save(file, data)
        return 'file://' + str(file)

    def upload(self, local, key):
        data = Path(local).read_bytes()
        checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
        response = self.aws('s3api', 'put-object', '--bucket', self.spec['bucket'], '--key', key, '--body', str(local), '--checksum-algorithm', 'SHA256', '--checksum-sha256', checksum, '--server-side-encryption', 'AES256')
        head = self.aws('s3api', 'head-object', '--bucket', self.spec['bucket'], '--key', key, '--checksum-mode', 'ENABLED')
        if response.get('ChecksumSHA256') != checksum or head.get('ChecksumSHA256') != checksum or head['ContentLength'] != len(data):
            raise RuntimeError('Control-plane S3 integrity mismatch: ' + key)

    def put_json(self, name, data):
        file = self.directory / ('upload-' + name.replace('/', '-') + '.json')
        save(file, data)
        self.upload(file, self.spec['prefix'] + '/' + name)

    def role(self, name, trust):
        existing = self.aws('iam', 'get-role', '--role-name', name, optional=True)
        if not existing:
            self.aws('iam', 'create-role', '--role-name', name, '--assume-role-policy-document', self.document(name + '-trust.json', trust), '--tags', f'Key=ElyumPilotId,Value={self.spec["id"]}')
        elif {tag['Key']: tag['Value'] for tag in existing['Role'].get('Tags', [])}.get('ElyumPilotId') != self.spec['id']:
            raise RuntimeError('Refusing to use a role owned by another campaign')
        return f'arn:aws:iam::{self.spec["account"]}:role/{name}'

    def prepare_resources(self):
        spec = self.spec
        bucket = spec['bucket']
        self.aws('s3api', 'create-bucket', '--bucket', bucket)
        self.state['bucketCreated'] = True
        self.record()
        self.aws('s3api', 'put-public-access-block', '--bucket', bucket, '--public-access-block-configuration', json.dumps(dict.fromkeys(['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets'], True)))
        self.aws('s3api', 'put-bucket-ownership-controls', '--bucket', bucket, '--ownership-controls', json.dumps({'Rules': [{'ObjectOwnership': 'BucketOwnerEnforced'}]}))
        self.aws('s3api', 'put-bucket-encryption', '--bucket', bucket, '--server-side-encryption-configuration', json.dumps({'Rules': [{'ApplyServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}}]}))
        self.aws('s3api', 'put-bucket-versioning', '--bucket', bucket, '--versioning-configuration', 'Status=Enabled')
        self.aws('s3api', 'put-bucket-tagging', '--bucket', bucket, '--tagging', json.dumps({'TagSet': [{'Key': 'ElyumPilotId', 'Value': spec['id']}]}))
        tls = {'Version': '2012-10-17', 'Statement': [{'Sid': 'RequireTLS', 'Effect': 'Deny', 'Principal': '*', 'Action': 's3:*', 'Resource': [f'arn:aws:s3:::{bucket}', f'arn:aws:s3:::{bucket}/*'], 'Condition': {'Bool': {'aws:SecureTransport': 'false'}}}]}
        self.aws('s3api', 'put-bucket-policy', '--bucket', bucket, '--policy', self.document('bucket-policy.json', tls))
        self.put_json('campaign.json', {'id': spec['id'], 'state': 'INCOMPLETE', 'reason': 'Preparation in progress', 'planned': spec['plannedExecutions'], 'at': now()})
        initial = self.directory / 'summary-initial.md'
        initial.write_text('# Elyum AWS pilot\n\nState: INCOMPLETE\n\nPreparation in progress. Planned executions: ' + str(spec['plannedExecutions']) + '. No official collection.\n')
        self.upload(initial, spec['prefix'] + '/summary.md')
        for filename in ['pilot-spec.json', 'matrix.json', 'preflight.json', 'pilot-plan.md']:
            self.upload(self.directory / filename, spec['prefix'] + '/inputs/' + filename)
        self.upload(Path(spec['bundle']), spec['prefix'] + '/inputs/source.tar.gz')
        sg = self.aws('ec2', 'create-security-group', '--group-name', spec['id'], '--description', 'Elyum pilot loopback only; no ingress', '--vpc-id', spec['vpc'], '--tag-specifications', json.dumps([{'ResourceType': 'security-group', 'Tags': [{'Key': 'ElyumPilotId', 'Value': spec['id']}]}]))['GroupId']
        self.state['securityGroup'] = sg
        self.record()
        group = spec['id']
        self.aws('scheduler', 'create-schedule-group', '--name', group, '--tags', f'Key=ElyumPilotId,Value={spec["id"]}')
        self.state['scheduleGroup'] = group
        self.record()
        trust = {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Principal': {'Service': 'scheduler.amazonaws.com'}, 'Action': 'sts:AssumeRole', 'Condition': {'StringEquals': {'aws:SourceAccount': spec['account'], 'aws:SourceArn': f'arn:aws:scheduler:{REGION}:{spec["account"]}:schedule-group/{group}'}}}]}
        self.state['schedulerRoleName'] = spec['id'] + '-stop'
        self.state['schedulerRoleArn'] = self.role(self.state['schedulerRoleName'], trust)
        self.record()
        self.state['vmRoleName'] = spec['id'] + '-vm'
        # EC2 instance-profile assumption does not support the Scheduler SourceArn condition.
        self.state['vmRoleArn'] = self.role(self.state['vmRoleName'], {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Principal': {'Service': 'ec2.amazonaws.com'}, 'Action': 'sts:AssumeRole'}]})
        self.record()
        permissions = {'Version': '2012-10-17', 'Statement': [
            {'Sid': 'CampaignBucketList', 'Effect': 'Allow', 'Action': ['s3:ListBucket'], 'Resource': f'arn:aws:s3:::{bucket}', 'Condition': {'StringLike': {'s3:prefix': [spec['prefix'], spec['prefix'] + '/*']}}},
            {'Sid': 'CampaignObjectsOnly', 'Effect': 'Allow', 'Action': ['s3:GetObject', 's3:PutObject'], 'Resource': f'arn:aws:s3:::{bucket}/{spec["prefix"]}/*'},
            {'Sid': 'SSMRegistrationAndChannels', 'Effect': 'Allow', 'Action': ['ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel', 'ssmmessages:CreateDataChannel', 'ssmmessages:OpenControlChannel', 'ssmmessages:OpenDataChannel'], 'Resource': '*'}]}
        self.aws('iam', 'put-role-policy', '--role-name', self.state['vmRoleName'], '--policy-name', 'pilot', '--policy-document', self.document('vm-permissions.json', permissions))
        self.aws('iam', 'create-instance-profile', '--instance-profile-name', self.state['vmRoleName'], '--tags', f'Key=ElyumPilotId,Value={spec["id"]}')
        self.state['profile'] = self.state['vmRoleName']
        self.record()
        self.aws('iam', 'add-role-to-instance-profile', '--instance-profile-name', self.state['profile'], '--role-name', self.state['vmRoleName'])
        self.aws('iam', 'wait', 'instance-profile-exists', '--instance-profile-name', self.state['profile'])
        time.sleep(10)

    def launch(self, kind):
        spec = self.spec
        if kind == 'canary':
            script = '#!/bin/bash\nset -eu\nsystemd-run --unit=elyum-canary-local-limit --on-active=15m /sbin/shutdown -h now\necho "EL YUM DEADLINE CANARY: no application load"\nnohup sleep 900 >/dev/null 2>&1 &\n'
        else:
            script = (HERE / 'bootstrap.sh').read_text().replace('__BUCKET__', spec['bucket']).replace('__PREFIX__', spec['prefix']).replace('__CODE_SHA__', spec['codeSha']).replace('__ID__', spec['id']).replace('__AWSCLI_SHA256__', spec['assets']['awscli']['sha256'])
        data = base64.b64encode(script.encode()).decode()
        request = {'ImageId': spec['ami'], 'InstanceType': 'c6i.xlarge', 'MinCount': 1, 'MaxCount': 1, 'ClientToken': spec['id'] + '-' + kind, 'NetworkInterfaces': [{'DeviceIndex': 0, 'SubnetId': spec['subnet'], 'AssociatePublicIpAddress': True, 'Groups': [self.state['securityGroup']]}], 'BlockDeviceMappings': [{'DeviceName': '/dev/sda1', 'Ebs': {'VolumeSize': 20, 'VolumeType': 'gp3', 'Iops': 3000, 'Throughput': 125, 'Encrypted': True, 'DeleteOnTermination': True}}], 'MetadataOptions': {'HttpEndpoint': 'enabled', 'HttpTokens': 'required', 'HttpPutResponseHopLimit': 1}, 'InstanceInitiatedShutdownBehavior': 'terminate', 'DisableApiTermination': False, 'Monitoring': {'Enabled': False}, 'UserData': data, 'TagSpecifications': [{'ResourceType': resource, 'Tags': [{'Key': 'ElyumPilotId', 'Value': spec['id']}, {'Key': 'Name', 'Value': spec['id'] + '-' + kind}, {'Key': 'Report', 'Value': f's3://{spec["bucket"]}/{spec["prefix"]}/summary.md'}]} for resource in ['instance', 'volume']]}
        if kind == 'benchmark': request['IamInstanceProfile'] = {'Name': self.state['profile']}
        launched = self.aws('ec2', 'run-instances', '--cli-input-json', self.document(kind + '-launch-request.json', request))['Instances'][0]
        entry = {'kind': kind, 'id': launched['InstanceId'], 'launchTime': launched['LaunchTime'], 'volumes': [item['Ebs']['VolumeId'] for item in launched.get('BlockDeviceMappings', [])]}
        self.state['instances'].append(entry)
        self.record()
        deadline = dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=spec['canaryDeadlineSeconds'] if kind == 'canary' else spec['maxVmSeconds'])
        schedule_name = kind + '-deadline'
        policy = {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Action': 'ec2:TerminateInstances', 'Resource': [f'arn:aws:ec2:{REGION}:{spec["account"]}:instance/{item["id"]}' for item in self.state['instances']]}]}
        self.aws('iam', 'put-role-policy', '--role-name', self.state['schedulerRoleName'], '--policy-name', 'terminate-pilot-only', '--policy-document', self.document('terminate-permissions.json', policy))
        time.sleep(5)
        target = {'Arn': 'arn:aws:scheduler:::aws-sdk:ec2:terminateInstances', 'RoleArn': self.state['schedulerRoleArn'], 'Input': json.dumps({'InstanceIds': [entry['id']]}), 'RetryPolicy': {'MaximumEventAgeInSeconds': 300, 'MaximumRetryAttempts': 3}}
        self.aws('scheduler', 'create-schedule', '--name', schedule_name, '--group-name', self.state['scheduleGroup'], '--schedule-expression', 'at(' + deadline.strftime('%Y-%m-%dT%H:%M:%S') + ')', '--schedule-expression-timezone', 'UTC', '--flexible-time-window', '{"Mode":"OFF"}', '--target', json.dumps(target), '--action-after-completion', 'DELETE')
        self.state['schedules'].append(schedule_name)
        entry['deadlineAt'] = deadline.isoformat()
        entry['schedule'] = self.aws('scheduler', 'get-schedule', '--name', schedule_name, '--group-name', self.state['scheduleGroup'])
        self.record()
        if kind == 'benchmark':
            self.put_json('control/armed.json', {'id': spec['id'], 'instanceId': entry['id'], 'deadlineAt': entry['deadlineAt'], 'scheduleArn': entry['schedule']['Arn']})
        print(json.dumps({'event': 'launched', **entry}), flush=True)
        return entry

    def observe(self, entry):
        instance = self.aws('ec2', 'describe-instances', '--instance-ids', entry['id'])['Reservations'][0]['Instances'][0]
        entry['observedState'] = instance['State']['Name']
        entry['availabilityZone'] = instance['Placement']['AvailabilityZone']
        entry['stateReason'] = instance.get('StateReason')
        entry['volumes'] = [item['Ebs']['VolumeId'] for item in instance.get('BlockDeviceMappings', [])] or entry['volumes']
        if instance.get('StateTransitionReason'): entry['transitionReason'] = instance['StateTransitionReason']
        self.record()
        return instance

    def wait(self, entry):
        end = dt.datetime.fromisoformat(entry['deadlineAt']) + dt.timedelta(minutes=10)
        while dt.datetime.now(dt.timezone.utc) < end:
            instance = self.observe(entry)
            print(json.dumps({'event': 'status', 'at': now(), 'kind': entry['kind'], 'state': instance['State']['Name']}), flush=True)
            if instance['State']['Name'] == 'terminated':
                entry['terminatedObservedAt'] = now()
                self.record()
                return
            time.sleep(45)
        self.aws('ec2', 'terminate-instances', '--instance-ids', entry['id'])
        raise RuntimeError('Independent termination did not complete before the observation limit')

    def cleanup(self):
        if self.state.get("temporaryResourcesRemoved"): return
        errors = []
        for item in self.state['instances']:
            try:
                instance = self.observe(item)
                if instance['State']['Name'] != 'terminated':
                    self.aws('ec2', 'terminate-instances', '--instance-ids', item['id'])
                    self.aws('ec2', 'wait', 'instance-terminated', '--instance-ids', item['id'])
                    self.observe(item)
                for volume in item.get('volumes', []):
                    response = subprocess.run(['aws', 'ec2', 'describe-volumes', '--region', REGION, '--volume-ids', volume], text=True, capture_output=True)
                    if 'InvalidVolume.NotFound' not in response.stderr:
                        raise RuntimeError('Volume still exists or deletion could not be verified: ' + volume)
                item['volumesDeleted'] = True
            except Exception as error: errors.append(str(error))
        if errors:
            self.state['cleanupErrors'] = errors; self.record(); return
        for name in self.state['schedules']:
            self.aws('scheduler', 'delete-schedule', '--name', name, '--group-name', self.state['scheduleGroup'], optional=True)
        if self.state.get('scheduleGroup'):
            self.aws('scheduler', 'delete-schedule-group', '--name', self.state['scheduleGroup'], optional=True)
        if self.state.get('profile') and self.aws('iam', 'get-instance-profile', '--instance-profile-name', self.state['profile'], optional=True):
            self.aws('iam', 'remove-role-from-instance-profile', '--instance-profile-name', self.state['profile'], '--role-name', self.state['vmRoleName'])
            self.aws('iam', 'delete-instance-profile', '--instance-profile-name', self.state['profile'])
        for field, policy in [('vmRoleName', 'pilot'), ('schedulerRoleName', 'terminate-pilot-only')]:
            if self.state.get(field):
                self.aws('iam', 'delete-role-policy', '--role-name', self.state[field], '--policy-name', policy, optional=True)
                self.aws('iam', 'delete-role', '--role-name', self.state[field], optional=True)
        if self.state.get('securityGroup'):
            for attempt in range(12):
                try:
                    self.aws('ec2', 'delete-security-group', '--group-id', self.state['securityGroup']); break
                except RuntimeError:
                    if attempt == 11: raise
                    time.sleep(10)
        self.state['temporaryResourcesRemoved'] = True
        self.record()

    def run(self):
        if self.state['state'] != 'PREPARED': raise RuntimeError('Campaign cannot be resumed or restarted; inspect or clean it instead')
        self.state['state'] = 'INCOMPLETE'; self.state['startedAt'] = now(); self.record()
        try:
            self.prepare_resources()
            canary = self.launch('canary')
            self.wait(canary)
            if dt.datetime.now(dt.timezone.utc) < dt.datetime.fromisoformat(canary['deadlineAt']) - dt.timedelta(seconds=30): raise RuntimeError('Canary terminated before its independent deadline')
            self.put_json('control/canary.json', canary)
            benchmark = self.launch('benchmark')
            self.wait(benchmark)
            terminal_file = self.directory / 'remote-terminal.json'
            response = self.aws('s3api', 'get-object', '--bucket', self.spec['bucket'], '--key', self.spec['prefix'] + '/terminal.json', str(terminal_file), optional=True)
            if response is None:
                self.state['state'] = 'INCOMPLETE'; self.state['reason'] = 'Instance terminated without a verified terminal marker; recover raw checkpoints, do not resume this pilot.'
                self.put_json('terminal.json', {'id': self.spec['id'], 'state': 'INCOMPLETE', 'reason': self.state['reason'], 'endedAt': now()})
                partial = self.directory / 'summary-incomplete.md'
                partial.write_text('# Elyum AWS pilot incomplete\n\n' + self.state['reason'] + '\n\nPlanned: ' + str(self.spec['plannedExecutions']) + '. Confirmed counts require recovery from the preserved phase checkpoints.\n')
                self.upload(partial, self.spec['prefix'] + '/summary.md')
                remote = self.aws('s3api', 'list-objects-v2', '--bucket', self.spec['bucket'], '--prefix', self.spec['prefix'] + '/')
                self.put_json('control/recovery-inventory.json', remote)
            else:
                terminal = json.loads(terminal_file.read_text())
                self.state['state'] = terminal['state']; self.state['reason'] = terminal.get('reason')
        except Exception as error:
            self.state['state'] = 'FAILED'; self.state['reason'] = str(error)
            self.record()
            if self.state.get('bucketCreated'):
                self.put_json('control/failure.json', {'id': self.spec['id'], 'state': 'FAILED', 'reason': str(error), 'at': now()})
                if self.aws('s3api', 'head-object', '--bucket', self.spec['bucket'], '--key', self.spec['prefix'] + '/terminal.json', optional=True) is None:
                    self.put_json('terminal.json', {'id': self.spec['id'], 'state': 'FAILED', 'reason': str(error), 'endedAt': now()})
                    failed_report = self.directory / 'summary-failed.md'
                    failed_report.write_text('# AWS pilot failed\n\n' + str(error) + '\n\nNo automatic restart. Inspect control/ and checkpoints.\n')
                    self.upload(failed_report, self.spec['prefix'] + '/summary.md')
        finally:
            self.state['endedAt'] = now(); self.record()
            try: self.cleanup()
            except Exception as error: self.state['cleanupErrors'] = [str(error)]; self.record()
            if self.state.get('bucketCreated'):
                self.put_json('control/resources-final.json', self.state)
                self.upload(self.directory / 'operations.jsonl', self.spec['prefix'] + '/control/operations.jsonl')
            print(json.dumps(self.state), flush=True)


def prepare(directory, preflight_file=None):
    directory = Path(directory).resolve()
    if (directory / 'resources.json').exists() or (directory / 'pilot-spec.json').exists():
        raise RuntimeError('Campaign already prepared; do not replace or restart it')
    if subprocess.check_output(['git', '-C', str(ROOT), 'status', '--porcelain'], text=True).strip():
        raise RuntimeError('Commit the code and plan before preparing an AWS source bundle')
    directory.mkdir(parents=True, exist_ok=True)
    if preflight_file is None:
        subprocess.run([sys.executable, str(HERE / 'preflight.py')], check=True)
        preflight_file = ROOT / 'packages/evaluation/results/aws/preflight/preflight.json'
    preflight = json.loads(Path(preflight_file).read_text())
    age = dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(preflight['checkedAt'])
    if age > dt.timedelta(hours=2): raise RuntimeError('Price and identity preflight is too old')
    if preflight['prices']['ec2'][0]['rate']['pricePerUnit']['USD'] != '0.1700000000':
        raise RuntimeError('EC2 cost changed; review the pilot budget before launch')
    spec = json.loads((ROOT / 'packages/evaluation/benchmarks/aws-pilot.json').read_text())
    spec.update({'id': directory.name, 'account': preflight['identity']['Account'], 'assets': preflight['assets'], 'codeSha': subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()})
    if not spec['id'].startswith('e3p-') or len(spec['id']) > 40: raise RuntimeError('Use a short e3p- campaign identifier')
    spec['bucket'] = f'elyum-e3-{spec["account"]}-{spec["id"]}'
    spec['prefix'] = 'pilot/' + spec['id']
    bundle = directory / 'source.tar.gz'
    with tempfile.TemporaryDirectory(prefix='elyum-source-') as temporary:
        snapshot = Path(temporary) / 'checkout'
        subprocess.run(['git', 'init', '-q', str(snapshot)], check=True)
        subprocess.run(['git', '-C', str(snapshot), 'fetch', '--depth=1', '--no-tags', str(ROOT), 'HEAD'], check=True)
        subprocess.run(['git', '-C', str(snapshot), 'checkout', '-q', '--detach', 'FETCH_HEAD'], check=True)
        with tarfile.open(bundle, 'w:gz') as archive: archive.add(snapshot, arcname='.')
    spec['bundle'] = str(bundle)
    spec['bundleSha256'] = hashlib.sha256(bundle.read_bytes()).hexdigest()
    save(directory / 'pilot-spec.json', spec)
    save(directory / 'preflight.json', preflight)
    (directory / 'pilot-plan.md').write_text((ROOT / 'docs/evaluation/e3-aws-pilot-plan-2026-11-27.md').read_text())
    script = "import fs from 'node:fs'; import {buildPlan} from './packages/evaluation/scripts/performance/schedule.mjs'; const spec=JSON.parse(fs.readFileSync(process.argv[1])); console.log(JSON.stringify(spec.phases.flatMap(p=>buildPlan(p.config).map(row=>({phase:p.name,...row})))));"
    matrix = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script, str(directory / 'pilot-spec.json')], cwd=ROOT, text=True))
    if len(matrix) != spec['plannedExecutions']: raise RuntimeError('Pilot matrix count mismatch')
    save(directory / 'matrix.json', matrix)
    print(json.dumps({'prepared': str(directory), 'codeSha': spec['codeSha'], 'planned': len(matrix), 'bucket': spec['bucket'], 'prefix': spec['prefix']}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['prepare', 'run', 'status', 'cleanup'])
    parser.add_argument('--directory', required=True)
    parser.add_argument('--preflight')
    args = parser.parse_args()
    if args.action == 'prepare':
        prepare(args.directory, args.preflight)
        return 0
    control = Control(args.directory)
    if args.action == 'run': control.run()
    elif args.action == 'cleanup': control.cleanup(); print(json.dumps(control.state))
    else: print(json.dumps(control.state))
    return 0 if control.state['state'] == 'SUCCEEDED' and not control.state.get('cleanupErrors') else 1


if __name__ == '__main__': sys.exit(main())

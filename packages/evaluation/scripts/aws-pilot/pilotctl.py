#!/usr/bin/env python3
"""AWS campaign control plane. Official mode requires a matching human review record."""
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
import signal
import time

from aws_trace import AuditedCli, verified_upload
from launch_contract import build_launch_request, launch_arguments, render_script, validate_serialization

REGION = 'us-east-1'
ROOT = Path(__file__).resolve().parents[4]
HERE = Path(__file__).resolve().parent


class ControllerInterrupted(Exception):
    pass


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
        for field, value in {'vmRoleName': self.spec['id'] + '-vm', 'schedulerRoleName': self.spec['id'] + '-stop', 'profile': self.spec['id'] + '-vm', 'scheduleGroup': self.spec['id']}.items():
            self.state.setdefault(field, value)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.cli = AuditedCli(self.directory / 'operations.jsonl', profile=self.spec.get('controllerProfile', 'default'))

    def check_official(self):
        if self.spec.get('mode', 'pilot') != 'collect': return
        reviewed = self.directory / 'reviewed-campaign.json'
        approval = self.directory / 'approval.json'
        review = json.loads(subprocess.check_output(['node', str(HERE.parent / 'performance/review.mjs'), '--campaign', str(reviewed), '--approval', str(approval)], cwd=ROOT, text=True))
        if review['sha'] != self.spec['codeSha']: raise RuntimeError('Official code SHA changed after preparation')
        original = json.loads(reviewed.read_text())
        for field in original:
            if self.spec.get(field) != original[field]: raise RuntimeError('Prepared official configuration changed: ' + field)
        if self.spec.get('approval') != json.loads(approval.read_text()): raise RuntimeError('Prepared human review record changed')

    def record(self):
        save(self.file, self.state)

    def aws(self, *args, optional=False):
        return self.cli.call(*args, optional=optional, timeout=90)

    def download(self, key, local, optional=False):
        response = self.aws('s3api', 'get-object', '--bucket', self.spec['bucket'], '--key', key, '--checksum-mode', 'ENABLED', str(local), optional=optional)
        if response is None: return None
        checksum = base64.b64encode(hashlib.sha256(Path(local).read_bytes()).digest()).decode()
        if response.get('ChecksumSHA256') != checksum:
            raise RuntimeError('Downloaded control object checksum mismatch: ' + key)
        return json.loads(Path(local).read_text())

    def document(self, name, data):
        file = self.directory / name
        save(file, data)
        return 'file://' + str(file)

    def upload(self, local, key):
        return verified_upload(self.cli, local, self.spec['bucket'], key)

    def put_json(self, name, data):
        file = self.directory / ('upload-' + name.replace('/', '-') + '.json')
        save(file, data)
        return self.upload(file, self.spec['prefix'] + '/' + name)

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
        identity = self.aws('sts', 'get-caller-identity')
        if identity['Account'] != spec['account']: raise RuntimeError('AWS identity changed after preflight')
        if not spec.get('s3Preflight', {}).get('state') == 'SUCCEEDED': raise RuntimeError('A successful isolated S3 preflight is required before provisioning')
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
        initial.write_text('# Elyum AWS pilot\n\nState: INCOMPLETE\n\nPreparation in progress. Planned executions: ' + str(spec['plannedExecutions']) + '. Mode: ' + spec.get('mode', 'pilot') + '.\n')
        self.upload(initial, spec['prefix'] + '/summary.md')
        for filename in (['controller-persistence.json', 'controller-service-launch.json'] if spec.get('controllerProtection', {}).get('persistence', {}).get('required') else []) + (['approval.json', 'reviewed-campaign.json'] if spec.get('mode') == 'collect' else []) + ['pilot-spec.json', 'matrix.json', 'preflight.json', 'pilot-plan.md', 's3-preflight.json', 's3-preflight-audit.jsonl'] + (['controller-inhibitor.json'] if spec.get('controllerProtection', {}).get('required') else []):
            self.upload(self.directory / filename, spec['prefix'] + '/inputs/' + filename)
        self.upload(Path(spec['bundle']), spec['prefix'] + '/inputs/source.tar.gz')
        for file in sorted((self.directory / 'launch-preflight').iterdir()): self.upload(file, spec['prefix'] + '/inputs/launch-preflight/' + file.name)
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

    def verify_launch_templates(self):
        self.scripts = {}
        proofs = {}
        for kind in ['canary', 'benchmark']:
            script = render_script(self.spec, kind)
            self.scripts[kind] = script
            directory = self.directory / 'launch-preflight';directory.mkdir(exist_ok=True)
            request_file = directory / (kind + '-request.json')
            save(request_file, build_launch_request(self.spec, kind, script, 'sg-00000000000000000', self.state['profile']))
            (directory / (kind + '-userdata.sh')).write_text(script)
            proofs[kind] = validate_serialization(request_file, script, directory / (kind + '-proof.json'), self.spec.get('controllerProfile', 'default'))
        self.state['launchPreflight'] = proofs;self.record()

    def launch(self, kind):
        spec = self.spec
        script = self.scripts[kind]
        request = build_launch_request(spec, kind, script, self.state['securityGroup'], self.state['profile'])
        request_file = self.directory / (kind + '-launch-request.json');save(request_file, request)
        script_file = self.directory / (kind + '-userdata.sh');script_file.write_text(script)
        proof_file = self.directory / (kind + '-launch-proof.json')
        proof = validate_serialization(request_file, script, proof_file, spec.get('controllerProfile', 'default'))
        self.upload(proof_file, spec['prefix'] + '/control/' + kind + '-launch-proof.json')
        self.upload(request_file, spec['prefix'] + '/control/' + kind + '-launch-request.json')
        self.upload(script_file, spec['prefix'] + '/control/' + kind + '-userdata.sh')
        if hashlib.sha256(request_file.read_bytes()).hexdigest() != proof['requestSha256']: raise RuntimeError('Verified launch JSON changed before RunInstances')
        launched = self.aws(*launch_arguments(request_file))['Instances'][0]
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
        response = self.aws('ec2', 'describe-instances', '--instance-ids', entry['id'], optional=True)
        matches = [instance for reservation in (response or {}).get('Reservations', []) for instance in reservation.get('Instances', [])]
        instance = matches[0] if matches else {'State': {'Name': 'absent'}}
        entry['observedState'] = instance['State']['Name']
        if matches:
            entry['availabilityZone'] = instance['Placement']['AvailabilityZone']
            entry['stateReason'] = instance.get('StateReason')
            entry['volumes'] = [item['Ebs']['VolumeId'] for item in instance.get('BlockDeviceMappings', [])] or entry.get('volumes', [])
            if instance.get('StateTransitionReason'): entry['transitionReason'] = instance['StateTransitionReason']
        self.record()
        return instance

    def wait(self, entry):
        end = dt.datetime.fromisoformat(entry['deadlineAt']) + dt.timedelta(seconds=self.spec.get("controllerGraceSeconds", 600))
        while dt.datetime.now(dt.timezone.utc) < end:
            instance = self.observe(entry)
            print(json.dumps({'event': 'status', 'at': now(), 'kind': entry['kind'], 'state': instance['State']['Name']}), flush=True)
            if instance['State']['Name'] in ['terminated', 'absent']:
                entry['terminatedObservedAt'] = now()
                self.record()
                return
            time.sleep(45)
        self.aws('ec2', 'terminate-instances', '--instance-ids', entry['id'])
        raise RuntimeError('Independent termination did not complete before the observation limit')

    def cleanup(self):
        # Re-discover atomically tagged resources: the create response may have been lost.
        errors = []
        checks = []
        def attempt(label, function):
            try:
                value = function()
                checks.append({'resource': label, 'verified': True})
                return value
            except Exception as error:
                errors.append(label + ': ' + str(error))
                checks.append({'resource': label, 'verified': False, 'error': str(error)})
                return None
        discovered = attempt('instance-discovery', lambda: self.aws('ec2', 'describe-instances', '--filters', 'Name=tag:ElyumPilotId,Values=' + self.spec['id']))
        for reservation in (discovered or {}).get('Reservations', []):
            for instance in reservation.get('Instances', []):
                if not any(item['id'] == instance['InstanceId'] for item in self.state['instances']):
                    self.state['instances'].append({'id': instance['InstanceId'], 'kind': 'recovered', 'launchTime': instance['LaunchTime'], 'volumes': [v['Ebs']['VolumeId'] for v in instance.get('BlockDeviceMappings', [])]})
        volume_ids = {v for instance in self.state['instances'] for v in instance.get('volumes', [])}
        volumes = attempt('volume-discovery', lambda: self.aws('ec2', 'describe-volumes', '--filters', 'Name=tag:ElyumPilotId,Values=' + self.spec['id']))
        volume_ids.update(v['VolumeId'] for v in (volumes or {}).get('Volumes', []))
        def terminate(item):
            instance = self.observe(item)
            if instance['State']['Name'] not in ['terminated', 'absent']:
                self.aws('ec2', 'terminate-instances', '--instance-ids', item['id'], optional=True)
                self.aws('ec2', 'wait', 'instance-terminated', '--instance-ids', item['id'], optional=True)
                if self.observe(item)['State']['Name'] not in ['terminated', 'absent']: raise RuntimeError('Instance still active')
            item.setdefault('terminatedObservedAt', now())
        for item in self.state['instances']: attempt(item['id'], lambda item=item: terminate(item))
        def remove_volume(volume):
            for retry in range(12):
                current = self.aws('ec2', 'describe-volumes', '--volume-ids', volume, optional=True)
                if not current or not current.get('Volumes'): return
                if current['Volumes'][0]['State'] == 'available': self.aws('ec2', 'delete-volume', '--volume-id', volume, optional=True)
                if retry < 11: time.sleep(5)
            raise RuntimeError('Volume deletion not confirmed')
        for volume in sorted(volume_ids): attempt(volume, lambda volume=volume: remove_volume(volume))
        # Keep the external guard and SSM rights when instance/volume verification fails.
        if not errors:
            group = self.state.get('scheduleGroup')
            def schedules():
                if group and self.aws('scheduler', 'get-schedule-group', '--name', group, optional=True):
                    remote = self.aws('scheduler', 'list-schedules', '--group-name', group)
                    for schedule in remote.get('Schedules', []): self.aws('scheduler', 'delete-schedule', '--name', schedule['Name'], '--group-name', group, optional=True)
                    self.aws('scheduler', 'delete-schedule-group', '--name', group, optional=True)
                    if self.aws('scheduler', 'get-schedule-group', '--name', group, optional=True):
                        for retry in range(12):
                            time.sleep(2)
                            if self.aws('scheduler', 'get-schedule-group', '--name', group, optional=True) is None: break
                        else: raise RuntimeError('Schedule group deletion not confirmed')
            attempt('scheduler', schedules)
            def profile():
                name = self.state.get('profile')
                current = self.aws('iam', 'get-instance-profile', '--instance-profile-name', name, optional=True) if name else None
                if current:
                    for role in current['InstanceProfile'].get('Roles', []): self.aws('iam', 'remove-role-from-instance-profile', '--instance-profile-name', name, '--role-name', role['RoleName'], optional=True)
                    self.aws('iam', 'delete-instance-profile', '--instance-profile-name', name, optional=True)
                    if self.aws('iam', 'get-instance-profile', '--instance-profile-name', name, optional=True): raise RuntimeError('Instance profile still exists')
            attempt('instance-profile', profile)
            for field, policy in [('vmRoleName', 'pilot'), ('schedulerRoleName', 'terminate-pilot-only')]:
                def role(field=field, policy=policy):
                    name = self.state.get(field)
                    current = self.aws('iam', 'get-role', '--role-name', name, optional=True) if name else None
                    if current:
                        if {t['Key']: t['Value'] for t in current['Role'].get('Tags', [])}.get('ElyumPilotId') != self.spec['id']: raise RuntimeError('Role is not owned by this campaign')
                        self.aws('iam', 'delete-role-policy', '--role-name', name, '--policy-name', policy, optional=True)
                        self.aws('iam', 'delete-role', '--role-name', name, optional=True)
                        if self.aws('iam', 'get-role', '--role-name', name, optional=True): raise RuntimeError('Role still exists')
                attempt(field, role)
            def security_group():
                groups = self.aws('ec2', 'describe-security-groups', '--filters', 'Name=tag:ElyumPilotId,Values=' + self.spec['id']).get('SecurityGroups', [])
                ids = {item['GroupId'] for item in groups}
                if self.state.get('securityGroup'): ids.add(self.state['securityGroup'])
                for group_id in ids:
                    for retry in range(12):
                        try:
                            self.aws('ec2', 'delete-security-group', '--group-id', group_id, optional=True)
                            if self.aws('ec2', 'describe-security-groups', '--group-ids', group_id, optional=True): raise RuntimeError('Security group still exists')
                            break
                        except RuntimeError:
                            if retry == 11: raise
                            time.sleep(5)
            attempt('security-group', security_group)
        self.state['cleanupErrors'] = errors
        self.state['temporaryResourcesRemoved'] = not errors
        self.state['cleanupVerifiedAt'] = now()
        self.state['cleanupChecks'] = checks
        self.record()

    def run(self):
        self.check_official()
        if self.state['state'] != 'PREPARED': raise RuntimeError('Campaign cannot be resumed or restarted; inspect or clean it instead')
        if self.spec.get('controllerProtection', {}).get('persistence', {}).get('required'):
            from persistent import verify_service
            verify_service(self.directory)
        if self.spec.get('controllerProtection', {}).get('required'):
            from monitored import verify_inhibitor
            verify_inhibitor(self.directory)
        self.state['state'] = 'INCOMPLETE'; self.state['startedAt'] = now(); self.record()
        try:
            self.verify_launch_templates()
            self.prepare_resources()
            canary = self.launch('canary')
            self.wait(canary)
            if dt.datetime.now(dt.timezone.utc) < dt.datetime.fromisoformat(canary['deadlineAt']) - dt.timedelta(seconds=30): raise RuntimeError('Canary terminated before its independent deadline')
            self.put_json('control/canary.json', canary)
            benchmark = self.launch('benchmark')
            self.wait(benchmark)
            terminal_file = self.directory / 'remote-terminal.json'
            response = self.download(self.spec['prefix'] + '/terminal.json', terminal_file, optional=True)
            if response is None:
                self.state['state'] = 'INCOMPLETE'; self.state['reason'] = 'Instance terminated without a verified terminal marker; recover raw checkpoints, do not resume this pilot.'
                partial = self.directory / 'summary-incomplete.md'
                partial.write_text('# Elyum AWS pilot incomplete\n\n' + self.state['reason'] + '\n\nPlanned: ' + str(self.spec['plannedExecutions']) + '. Confirmed counts require recovery from the preserved phase checkpoints.\n')
                self.upload(partial, self.spec['prefix'] + '/summary.md')
                remote = self.aws('s3api', 'list-objects-v2', '--bucket', self.spec['bucket'], '--prefix', self.spec['prefix'] + '/')
                self.put_json('control/recovery-inventory.json', remote)
            else:
                terminal = response
                if terminal.get('delivery') != 'S3_VERIFIED': raise RuntimeError('Terminal delivery is not verified')
                self.state['campaignTerminal'] = terminal
                self.state['state'] = terminal['state']; self.state['reason'] = terminal.get('reason')
                manifest = self.directory / 'remote-manifest.json'
                self.download(self.spec['prefix'] + '/manifest.json', manifest)
                if hashlib.sha256(manifest.read_bytes()).hexdigest() != terminal.get('manifestSha256'): raise RuntimeError('Terminal manifest hash mismatch')
                finalizer = self.download(self.spec['prefix'] + '/control/guest-finalization.json', self.directory / 'remote-guest-finalization.json', optional=True)
                if not finalizer or finalizer.get('errors') or finalizer.get('shutdown') != 'ACCEPTED_BY_OS' or not finalizer.get('processesStopped'):
                    raise RuntimeError('Guest finalization did not complete cleanly: ' + str(finalizer))
                self.state['guestFinalization'] = finalizer
        except Exception as error:
            self.state['state'] = 'INCOMPLETE' if isinstance(error, ControllerInterrupted) else 'FAILED'; self.state['reason'] = str(error)
            self.record()
            if self.state.get('bucketCreated'):
              try:
                self.put_json('control/failure.json', {'id': self.spec['id'], 'state': 'FAILED', 'reason': str(error), 'at': now()})
                if self.aws('s3api', 'head-object', '--bucket', self.spec['bucket'], '--key', self.spec['prefix'] + '/terminal.json', optional=True) is None:
                    failed_report = self.directory / 'summary-failed.md'
                    failed_report.write_text('# AWS pilot failed\n\n' + str(error) + '\n\nNo automatic restart. Inspect control/ and checkpoints.\n')
                    self.upload(failed_report, self.spec['prefix'] + '/summary.md')
              except Exception as publication_error:
                self.state['publicationError'] = str(publication_error); self.record()
        finally:
            self.state['endedAt'] = now(); self.record()
            try: self.cleanup()
            except Exception as error: self.state['cleanupErrors'] = [str(error)]; self.record()
            if self.state.get('cleanupErrors'):
                self.state['state'] = 'FAILED'
                self.state['reason'] = (self.state.get('reason') or '') + '; cleanup verification failed'
            if self.state.get('bucketCreated'):
                try:
                    measurement = {'produced': None, 'status': 'UNVERIFIED', 'key': None}
                    try:
                        remote = self.download(self.spec['prefix'] + '/terminal.json', self.directory / 'final-terminal-observation.json', optional=True)
                        if remote is None: measurement = {'produced': False, 'status': 'NOT_PRODUCED', 'key': None}
                        elif remote.get('delivery') == 'S3_VERIFIED' and remote.get('artifactRole') == 'FINAL_CAMPAIGN_PUBLICATION':
                            measurement = {'produced': True, 'status': 'PUBLISHED', 'key': self.spec['prefix'] + '/terminal.json', 'sha256': hashlib.sha256((self.directory / 'final-terminal-observation.json').read_bytes()).hexdigest()}
                        else: measurement['status'] = 'INVALID_TERMINAL'
                    except Exception as terminal_error: measurement['error'] = str(terminal_error)
                    if measurement['status'] != 'PUBLISHED' and self.state['state'] == 'SUCCEEDED':
                        self.state['state'] = 'FAILED';self.state['reason'] = 'Final measurement terminal could not be verified'
                    self.state['measurementTerminalStatus'] = measurement
                    receipts = []
                    receipts.append(self.put_json('control/resources-final.json', self.state))
                    receipts.append(self.upload(self.directory / 'operations.jsonl', self.spec['prefix'] + '/control/operations.jsonl'))
                    report = self.directory / 'control-final-summary.md'
                    report.write_text('# AWS pilot final operational state\n\nState: ' + self.state['state'] + '\n\nReason: ' + str(self.state.get('reason')) + '\n\nTemporary resources removed: ' + str(self.state.get('temporaryResourcesRemoved')) + '\n\nMeasurement terminal status: ' + json.dumps(measurement) + '\n\nCleanup: resources-final.json.\n')
                    receipts.append(self.upload(report, self.spec['prefix'] + '/control/final-summary.md'))
                    self.put_json('control/final-state.json', {'id': self.spec['id'], 'state': self.state['state'], 'reason': self.state.get('reason'), 'endedAt': now(), 'artifactRole': 'FINAL_OPERATIONAL_STATE', 'measurementTerminal': measurement['key'], 'measurementTerminalProduced': measurement['produced'], 'measurementTerminalStatus': measurement, 'temporaryResourcesRemoved': self.state.get('temporaryResourcesRemoved'), 'delivery': 'S3_VERIFIED', 'files': receipts})
                except Exception as error:
                    self.state['state'] = 'FAILED'; self.state['publicationError'] = str(error); self.record()
            print(json.dumps(self.state), flush=True)


def prepare(directory, preflight_file=None, untracked_evidence=(), s3_preflight=None, campaign_config=None, approval_file=None):
    directory = Path(directory).resolve()
    if (directory / 'resources.json').exists() or (directory / 'pilot-spec.json').exists():
        raise RuntimeError('Campaign already prepared; do not replace or restart it')
    if subprocess.run(['git', '-C', str(ROOT), 'diff', '--quiet', 'HEAD']).returncode:
        raise RuntimeError('Commit tracked code and plan before preparing an AWS source bundle')
    untracked = set(subprocess.check_output(['git', '-C', str(ROOT), 'ls-files', '--others', '--exclude-standard'], text=True).splitlines())
    if untracked != set(untracked_evidence):
        raise RuntimeError('Untracked evidence must be explicitly excluded and hashed: ' + str(sorted(untracked)))
    template_file = Path(campaign_config).resolve() if campaign_config else ROOT / 'packages/evaluation/benchmarks/aws-pilot.json'
    template = json.loads(template_file.read_text())
    if template.get('mode') == 'collect':
        if not approval_file: raise RuntimeError('Official preparation requires a separately supplied human approval record')
        subprocess.run(['node', str(HERE.parent / 'performance/review.mjs'), '--campaign', str(template_file), '--approval', str(Path(approval_file).resolve())], cwd=ROOT, check=True)
    directory.mkdir(parents=True, exist_ok=True)
    if template.get('mode') == 'collect':
        save(directory / 'reviewed-campaign.json', template)
        save(directory / 'approval.json', json.loads(Path(approval_file).read_text()))
    if preflight_file is None:
        subprocess.run([sys.executable, str(HERE / 'preflight.py')], check=True)
        preflight_file = ROOT / 'packages/evaluation/results/aws/preflight/preflight.json'
    preflight = json.loads(Path(preflight_file).read_text())
    age = dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(preflight['checkedAt'])
    if age > dt.timedelta(hours=2): raise RuntimeError('Price and identity preflight is too old')
    if preflight['prices']['ec2'][0]['rate']['pricePerUnit']['USD'] != '0.1700000000':
        raise RuntimeError('EC2 cost changed; review the pilot budget before launch')
    if not s3_preflight: raise RuntimeError('Provide the successful isolated --s3-preflight report')
    s3_result = json.loads(Path(s3_preflight).read_text())
    if s3_result['state'] != 'SUCCEEDED' or s3_result['region'] != REGION or s3_result['identity']['Account'] != preflight['identity']['Account']:
        raise RuntimeError('S3 preflight failed or identity/region mismatch')
    if dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(s3_result['endedAt']) > dt.timedelta(hours=2): raise RuntimeError('S3 preflight is too old')
    for name, expected in s3_result['implementationHashes'].items():
        if hashlib.sha256((HERE / name).read_bytes()).hexdigest() != expected: raise RuntimeError('S3 preflight code changed: ' + name)
    save(directory / 's3-preflight.json', s3_result)
    (directory / 's3-preflight-audit.jsonl').write_bytes((Path(s3_preflight).parent / 'aws-http.jsonl').read_bytes())
    if template.get('mode') == 'collect' and template['assets'] != preflight['assets']: raise RuntimeError('Pinned download hashes changed; review assets before official preparation')
    spec = template
    if spec.get('mode') == 'collect': spec['approval'] = json.loads(Path(approval_file).read_text())
    spec.update({'id': directory.name, 'account': preflight['identity']['Account'], 'assets': preflight['assets'], 'codeSha': subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()})
    if not spec['id'].startswith('e3f-' if spec.get('mode') == 'collect' else 'e3p-') or len(spec['id']) > 40: raise RuntimeError('Use a short e3p- pilot or e3f- official campaign identifier')
    spec['bucket'] = f'elyum-e3-{spec["account"]}-{spec["id"]}'
    spec['prefix'] = ('final/' if spec.get('mode') == 'collect' else 'pilot/') + spec['id']
    bundle = directory / 'source.tar.gz'
    with tempfile.TemporaryDirectory(prefix='elyum-source-') as temporary:
        snapshot = Path(temporary) / 'checkout'
        subprocess.run(['git', 'init', '-q', str(snapshot)], check=True)
        subprocess.run(['git', '-C', str(snapshot), 'fetch', '--depth=1', '--no-tags', str(ROOT), 'HEAD'], check=True)
        subprocess.run(['git', '-C', str(snapshot), 'checkout', '-q', '--detach', 'FETCH_HEAD'], check=True)
        if spec.get('mode') == 'collect':
            subprocess.run(['git', '-C', str(snapshot), 'fetch', '--depth=1', str(ROOT), 'refs/tags/' + spec['phases'][0]['config'].get('baselineTag', 'evaluation-baseline-v1') + ':refs/tags/' + spec['phases'][0]['config'].get('baselineTag', 'evaluation-baseline-v1')], check=True)
        with tarfile.open(bundle, 'w:gz') as archive: archive.add(snapshot, arcname='.')
    spec['s3Preflight'] = {k: s3_result[k] for k in ['id', 'state', 'endedAt', 'implementationHashes']}
    spec['controllerProfile'] = preflight.get('profile', 'default')
    spec['excludedUntrackedEvidence'] = [{'path': name, 'sha256': hashlib.sha256((ROOT / name).read_bytes()).hexdigest()} for name in sorted(untracked)]
    spec['bundle'] = str(bundle)
    spec['bundleSha256'] = hashlib.sha256(bundle.read_bytes()).hexdigest()
    save(directory / 'pilot-spec.json', spec)
    save(directory / 'preflight.json', preflight)
    (directory / 'pilot-plan.md').write_text((ROOT / spec.get('pilotPlan', 'docs/evaluation/e3-aws-pilot-plan-2026-11-27.md')).read_text())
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
    parser.add_argument('--s3-preflight')
    parser.add_argument('--campaign-config')
    parser.add_argument('--approval')
    parser.add_argument('--untracked-evidence', action='append', default=[])
    args = parser.parse_args()
    if args.action == 'prepare':
        prepare(args.directory, args.preflight, args.untracked_evidence, args.s3_preflight, args.campaign_config, args.approval)
        return 0
    control = Control(args.directory)
    def interrupted(signum, frame): raise ControllerInterrupted('Controller interrupted by signal ' + str(signum))
    if args.action == 'run':
        signal.signal(signal.SIGTERM, interrupted)
        signal.signal(signal.SIGINT, interrupted)
        control.run()
    elif args.action == 'cleanup': control.cleanup(); print(json.dumps(control.state))
    else: print(json.dumps(control.state))
    return 0 if control.state['state'] == 'SUCCEEDED' and not control.state.get('cleanupErrors') else 1


if __name__ == '__main__': sys.exit(main())

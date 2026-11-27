#!/usr/bin/env python3
"""Isolated real S3 gate. Creates no compute; preserves receipts and removes its probe bucket."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess

from aws_trace import AuditedCli, verified_upload


def probe(directory, simulate_transport=False):
    root = Path(directory).resolve();root.mkdir(parents=True, exist_ok=True)
    report_file = root / 'result.json'
    if report_file.exists(): raise RuntimeError('Use another isolated preflight directory')
    cli = AuditedCli(root / 'aws-http.jsonl', profile=os.environ.get('AWS_PROFILE', 'default'))
    faults = []
    if simulate_transport:
        native_run = cli.run
        def inject(command, **kwargs):
            operation = command[command.index('s3api') + 1] if 's3api' in command else None
            if operation in {'put-object','head-object','get-object'} and operation not in faults:
                faults.append(operation)
                cli.log({'event':'SIMULATED_TRANSPORT_FAULT', 'at':dt.datetime.now(dt.timezone.utc).isoformat(), 'operation':operation, 'beforeNetworkDispatch':True, 'purpose':'ISOLATED_RECOVERY_TEST_NOT_BENCHMARK'})
                raise subprocess.TimeoutExpired('simulated-before-dispatch', kwargs['timeout'])
            return native_run(command, **kwargs)
        cli.run = inject
    identity = cli.call('sts', 'get-caller-identity')
    identifier = root.name
    bucket = 'elyum-e3-s3check-' + identity['Account'] + '-' + identifier
    if len(bucket) > 63: raise RuntimeError('Probe identifier is too long')
    prefix = 'preflight/' + identifier
    result = {'id': identifier, 'state': 'FAILED', 'region': 'us-east-1', 'identity': identity, 'profile': cli.profile, 'bucket': bucket, 'prefix': prefix, 'startedAt': dt.datetime.now(dt.timezone.utc).isoformat(), 'receipts': [], 'implementationHashes': {name: hashlib.sha256(Path(__file__).with_name(name).read_bytes()).hexdigest() for name in ['aws_trace.py', 's3_preflight.py']}}
    created = False
    try:
        cli.call('s3api', 'create-bucket', '--bucket', bucket);created = True
        cli.call('s3api', 'put-public-access-block', '--bucket', bucket, '--public-access-block-configuration', json.dumps(dict.fromkeys(['BlockPublicAcls','IgnorePublicAcls','BlockPublicPolicy','RestrictPublicBuckets'], True)))
        cli.call('s3api', 'put-bucket-ownership-controls', '--bucket', bucket, '--ownership-controls', '{"Rules":[{"ObjectOwnership":"BucketOwnerEnforced"}]}')
        cli.call('s3api', 'put-bucket-encryption', '--bucket', bucket, '--server-side-encryption-configuration', '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}')
        cli.call('s3api', 'put-bucket-versioning', '--bucket', bucket, '--versioning-configuration', 'Status=Enabled')
        policy = {'Version':'2012-10-17','Statement':[{'Effect':'Deny','Principal':'*','Action':'s3:*','Resource':['arn:aws:s3:::'+bucket,'arn:aws:s3:::'+bucket+'/*'],'Condition':{'Bool':{'aws:SecureTransport':'false'}}}]}
        cli.call('s3api', 'put-bucket-policy', '--bucket', bucket, '--policy', json.dumps(policy))
        location = cli.call('s3api', 'get-bucket-location', '--bucket', bucket)
        if location.get('LocationConstraint') not in [None, 'us-east-1']: raise RuntimeError('Unexpected bucket region')
        for name, data in [('inputs/pilot-spec.json', json.dumps({'id':identifier,'kind':'ISOLATED_PREFLIGHT_NOT_A_BENCHMARK','nonce':secrets.token_hex(16),'padding':'x'*3600}).encode()), ('inputs/matrix.json', b'{"planned":44,"measured":false}\n'), ('inputs/source-sentinel.bin', secrets.token_bytes(32768))]:
            file = root / name.replace('/', '-');file.write_bytes(data)
            result['receipts'].append(verified_upload(cli, file, bucket, prefix + '/' + name))
        result['simulatedTransportOperations'] = faults
        if simulate_transport and set(faults) != {'put-object','head-object','get-object'}: raise RuntimeError('Recovery fault coverage incomplete')
        result['state'] = 'SUCCEEDED'
    except Exception as error: result['error'] = str(error)
    finally:
        if created:
            try:
                versions = cli.call('s3api', 'list-object-versions', '--bucket', bucket)
                for item in versions.get('Versions', []) + versions.get('DeleteMarkers', []): cli.call('s3api', 'delete-object', '--bucket', bucket, '--key', item['Key'], '--version-id', item['VersionId'])
                cli.call('s3api', 'delete-bucket', '--bucket', bucket)
                if cli.call('s3api', 'head-bucket', '--bucket', bucket, optional=True) is not None: raise RuntimeError('Probe bucket removal not confirmed')
                result['probeBucketRemoved'] = True
            except Exception as error: result['state'] = 'FAILED';result['cleanupError'] = str(error)
        result['endedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
        result['auditSha256'] = hashlib.sha256((root / 'aws-http.jsonl').read_bytes()).hexdigest()
        report_file.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result), flush=True)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser();parser.add_argument('--directory', required=True);parser.add_argument('--simulate-first-transport', action='store_true');args = parser.parse_args()
    raise SystemExit(0 if probe(args.directory, args.simulate_first_transport)['state'] == 'SUCCEEDED' else 1)

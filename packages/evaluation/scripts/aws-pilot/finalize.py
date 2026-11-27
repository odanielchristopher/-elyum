#!/usr/bin/env python3
"""Bounded guest finalization. Always requests OS shutdown, even if S3 is unavailable."""
import argparse
import base64
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile


def stamp():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def execute(args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=55)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or str(args) + ' failed')
    return result.stdout


def publish(file, bucket, key, run=execute):
    data = file.read_bytes()
    checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
    common = ['aws', '--region', 'us-east-1', '--cli-connect-timeout', '5', '--cli-read-timeout', '10', '--output', 'json']
    # The guest aws wrapper supplies the shared bounded transport policy.
    with tempfile.TemporaryDirectory(prefix='elyum-finalize-publication-') as temporary:
        snapshot = Path(temporary) / 'body';snapshot.write_bytes(data)
        response = json.loads(run(common + ['s3api', 'put-object', '--bucket', bucket, '--key', key, '--body', str(snapshot), '--checksum-algorithm', 'SHA256', '--checksum-sha256', checksum, '--server-side-encryption', 'AES256']))
        head = json.loads(run(common + ['s3api', 'head-object', '--bucket', bucket, '--key', key, '--checksum-mode', 'ENABLED']))
        downloaded = Path(temporary) / 'download'
        get = json.loads(run(common + ['s3api', 'get-object', '--bucket', bucket, '--key', key, '--checksum-mode', 'ENABLED', str(downloaded)]))
        version = response.get('VersionId')
        if not version or version != head.get('VersionId') or version != get.get('VersionId') or any(row.get('ChecksumSHA256') != checksum for row in [response, head, get]) or any(row.get('ContentLength') != len(data) for row in [head, get]) or downloaded.read_bytes() != data:
            raise RuntimeError('Finalization upload verification failed: ' + key)
    return {'key': key, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'versionId': version, 'downloadVerifiedAt': stamp()}



def finalize(root, bucket, prefix, pilot_id, code, stage, run=execute, shutdown='/sbin/shutdown', systemctl='/usr/bin/systemctl', log='/var/log/elyum-pilot.log'):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    record = {'id': pilot_id, 'stage': stage, 'guestExitCode': code, 'startedAt': stamp(), 'state': 'FAILED' if code else 'SUCCEEDED', 'errors': [], 'files': [], 'shutdown': 'NOT_REQUESTED'}
    def store(name, data):
        file = root / name
        file.write_text(json.dumps(data, indent=2) + '\n')
        return file
    def upload(file, key):
        receipt = publish(file, bucket, prefix + '/' + key, run)
        record['files'].append(receipt)
        return receipt
    try:
        # KillMode=control-group stops descendants too, including an interrupted oha.
        show = [systemctl, 'show', 'elyum-benchmark.service', '--property=MainPID', '--property=ActiveState', '--property=SubState']
        state = run(show)
        # A successful transient unit may already be unloaded. Do not turn its
        # verified inactive/PID-zero state into a stop('not loaded') failure.
        if 'MainPID=0' not in state or 'ActiveState=inactive' not in state:
            run([systemctl, 'stop', 'elyum-benchmark.service'])
            state = run(show)
        record['serviceFinalState'] = state
        if 'MainPID=0' not in state or not any(value in state.splitlines() for value in ['ActiveState=inactive', 'ActiveState=failed']):
            raise RuntimeError('Benchmark process group is still active: ' + state)
        record['processesStopped'] = True
        if Path(log).exists(): upload(Path(log), 'control/bootstrap.log')
        if (root / 'aws-http.jsonl').exists(): upload(root / 'aws-http.jsonl', 'control/aws-http-guest.jsonl')
        remote = root / 'verified-terminal.json'
        run(['aws', '--region', 'us-east-1', '--cli-connect-timeout', '5', '--cli-read-timeout', '10', 's3api', 'get-object', '--bucket', bucket, '--key', prefix + '/terminal.json', '--checksum-mode', 'ENABLED', str(remote)])
        terminal = json.loads(remote.read_text())
        if terminal.get('delivery') != 'S3_VERIFIED' or terminal.get('id') != pilot_id:
            raise RuntimeError('Guest terminal is not a verified final publication')
        manifest_file = root / 'verified-manifest.json'
        run(['aws', '--region', 'us-east-1', 's3api', 'get-object', '--bucket', bucket, '--key', prefix + '/manifest.json', str(manifest_file)])
        if hashlib.sha256(manifest_file.read_bytes()).hexdigest() != terminal.get('manifestSha256'):
            raise RuntimeError('Final terminal/manifest hash mismatch')
        record['state'] = terminal['state']
        record['campaignTerminal'] = {'key': prefix + '/terminal.json', 'sha256': hashlib.sha256(remote.read_bytes()).hexdigest(), 'delivery': 'S3_VERIFIED'}
    except Exception as error:
        record['state'] = 'FAILED'
        record['errors'].append(str(error))
        # Preserve local reports and all partial raw data if normal publication failed.
        try:
            archive = root / 'emergency-raw.tar.gz'
            with tarfile.open(archive, 'w:gz') as tar:
                if (root / 'results').exists(): tar.add(root / 'results', arcname='results')
                if Path(log).exists(): tar.add(log, arcname='bootstrap.log')
            upload(archive, 'emergency/raw.tar.gz')
            report = root / 'emergency-summary.md'
            report.write_text('# Elyum AWS pilot FAILED\n\nGuest finalization failed: ' + str(error) + '\n\nPartial raw data: emergency/raw.tar.gz. No automatic restart.\n')
            upload(report, 'emergency/summary.md')
            # Preserve any existing terminal; this supplemental status is authoritative
            # for finalization and can never turn a failed delivery into success.
            upload(store('emergency-state.json', {'id': pilot_id, 'state': 'FAILED', 'reason': str(error), 'delivery': 'S3_VERIFIED', 'files': record['files']}), 'emergency/terminal.json')
        except Exception as recovery_error:
            record['errors'].append('Emergency publication failed: ' + str(recovery_error))
    finally:
        # Do not let set -e, a failed upload, PATH, or a failed service stop bypass shutdown.
        try:
            run([shutdown, '-h', '+1'])
            record['shutdown'] = 'ACCEPTED_BY_OS'
        except Exception as error:
            record['errors'].append('Shutdown command failed: ' + str(error))
            record['shutdown'] = 'FALLBACK_REQUESTED'
            try: run([systemctl, 'poweroff', '--no-block'])
            except Exception as fallback: record['errors'].append('Poweroff fallback failed: ' + str(fallback))
        if record['errors']: record['state'] = 'FAILED'
        record['endedAt'] = stamp()
        file = store('guest-finalization.json', record)
        try: publish(file, bucket, prefix + '/control/guest-finalization.json', run)
        except Exception as error:
            record['errors'].append('Finalization receipt upload failed: ' + str(error))
            record['state'] = 'FAILED'
            store('guest-finalization.json', record)
    return record


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ['root', 'bucket', 'prefix', 'id', 'code', 'stage']: parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    result = finalize(args.root, args.bucket, args.prefix, args.id, int(args.code), args.stage)
    print(json.dumps(result), flush=True)

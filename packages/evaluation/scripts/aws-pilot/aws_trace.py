#!/usr/bin/env python3
"""Audited AWS CLI boundary: retain response metadata, never persist raw debug/auth."""
import argparse
import ast
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

HEADERS = {'date', 'content-length', 'etag', 'x-amz-request-id', 'x-amz-id-2', 'x-amzn-requestid', 'x-amz-version-id', 'x-amz-bucket-region', 'x-amz-delete-marker'}
ABSENT = {'404', 'NoSuchKey', 'NoSuchEntity', 'ResourceNotFoundException', 'InvalidInstanceID.NotFound', 'InvalidVolume.NotFound', 'InvalidGroup.NotFound'}


def now(): return dt.datetime.now(dt.timezone.utc).isoformat()


def safe_error(message):
    if re.search(r'authorization|credential|secret|security.token|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16}', message, re.I):
        return '[sensitive error text omitted]'
    return message[:2000]


def metadata(debug, returncode):
    # Debug exists only in process memory. Do not log it, even on parser failure.
    responses = []
    status = None
    for line in debug.splitlines():
        match = re.search(r'HTTP/1\.[01]"\s+(\d{3})', line)
        if match: status = int(match[1])
        if 'Response headers:' in line:
            try: headers = ast.literal_eval(line.split('Response headers:', 1)[1].strip())
            except (ValueError, SyntaxError): continue
            selected = {str(k).lower(): str(v) for k, v in headers.items() if str(k).lower() in HEADERS}
            responses.append({'httpStatus': status, 'headers': selected})
            status = None
    error = None
    if returncode:
        match = re.search(r'An error occurred \(([^)]+)\) when calling the \w+ operation(?: \([^\n]*\))?: ([^\n]*)', debug)
        if match: error = {'Code': match[1], 'Message': safe_error(match[2])}
        elif responses and responses[-1].get('httpStatus',0) and responses[-1]['httpStatus'] >= 400:
            error = {'Code':str(responses[-1]['httpStatus']), 'Message':'AWS HTTP error without a parsed error body'}
        elif 'Could not connect' in debug or 'ConnectTimeout' in debug or 'ReadTimeout' in debug or 'ConnectionClosed' in debug:
            error = {'Code': 'TRANSPORT_ERROR', 'Message': 'AWS connection failed; raw debug discarded'}
        else: error = {'Code': 'CLI_ERROR', 'Message': 'AWS CLI failed; raw debug discarded'}
    return responses, error


class AwsError(RuntimeError):
    def __init__(self, error, record):
        self.code = error['Code']
        self.record = record
        super().__init__('AWS (' + self.code + '): ' + error['Message'])


def cli_command(args, profile=None, region='us-east-1'):
    command = [os.environ.get('ELYUM_AWS_BINARY', 'aws'), '--debug', '--region', region, '--no-cli-pager', '--cli-connect-timeout', '3', '--cli-read-timeout', '10', '--output', 'json']
    if profile: command.extend(['--profile', profile])
    return command + list(args)


class AuditedCli:
    def __init__(self, logfile, profile=None, region='us-east-1', run=subprocess.run):
        self.logfile = Path(logfile)
        self.profile = profile
        self.region = region
        self.run = run
        self.identity = None

    def log(self, record):
        self.logfile.parent.mkdir(parents=True, exist_ok=True)
        with self.logfile.open('a') as file: file.write(json.dumps(record) + '\n')
        self.logfile.chmod(0o600)

    def call(self, *args, optional=False, timeout=30, context=None):
        # Only object publication/retrieval retries transport. Never retry EC2/IAM
        # mutations or authorization/HTTP/integrity errors by this policy.
        operation = args[args.index('s3api') + 1] if 's3api' in args else None
        retryable = operation in {'put-object', 'head-object', 'get-object'}
        deadline = time.monotonic() + min(timeout, 40)
        for attempt in range(1, (3 if retryable else 1) + 1):
            remaining = deadline - time.monotonic()
            if remaining <= 0: raise RuntimeError('S3 operation retry deadline exceeded')
            details = {**(context or {}), 'operationAttempt': attempt, 'operationMaxAttempts': 3, 'operationMaxSeconds': min(timeout, 40)} if retryable else context
            try:
                return self._call_once(*args, optional=optional, timeout=min(15, remaining) if retryable else timeout, context=details)
            except AwsError as error:
                if not retryable or error.code != 'TRANSPORT_ERROR' or attempt == 3: raise
                delay = min(attempt, max(0, deadline - time.monotonic()))
                self.log({'event':'TRANSPORT_RETRY_SCHEDULED', 'at':now(), 'operation':operation, 'bucket':args[args.index('--bucket')+1] if '--bucket' in args else None, 'key':args[args.index('--key')+1] if '--key' in args else None, 'failedAttempt':attempt, 'nextAttempt':attempt+1, 'delaySeconds':delay, 'possiblePutCommitted':operation == 'put-object'})
                if delay <= 0: raise
                time.sleep(delay)

    def _call_once(self, *args, optional=False, timeout=30, context=None):
        command = cli_command(args, self.profile, self.region)
        started = now(); clock = time.monotonic()
        record = {'startedAt': started, 'command': command, 'region': self.region, 'profile': self.profile or os.environ.get('AWS_PROFILE', 'ambient-default'), 'identity': self.identity, 'context': context}
        try:
            result = self.run(command, capture_output=True, text=True, timeout=timeout, env={**os.environ, 'AWS_PAGER': '', 'AWS_MAX_ATTEMPTS': '1', 'AWS_RETRY_MODE': 'standard'})
            responses, error = metadata(result.stderr, result.returncode)
            output = json.loads(result.stdout) if not result.returncode and result.stdout.strip() else {}
            if not result.returncode and not responses: error = {'Code':'AUDIT_METADATA_MISSING','Message':'No HTTP response metadata was captured'}
            record.update({'endpointHosts':sorted(set(re.findall(r'https://([A-Za-z0-9.-]+):\d+',result.stderr))), 'credentialRoleNames':re.findall(r'Found credentials from IAM Role: ([A-Za-z0-9_+=,.@-]+)',result.stderr), 'returncode': result.returncode, 'httpResponses': responses, 'error': error, 'response': {k: output[k] for k in ['VersionId', 'ChecksumSHA256', 'ContentLength', 'ETag'] if k in output}})
        except (subprocess.TimeoutExpired, OSError, json.JSONDecodeError) as failure:
            output = {}; error = {'Code': 'TRANSPORT_ERROR' if isinstance(failure, subprocess.TimeoutExpired) else 'CLI_ERROR', 'Message': type(failure).__name__}
            record.update({'returncode': 124, 'httpResponses': [], 'error': error, 'response': {}})
        record.update({'endedAt': now(), 'durationSeconds': time.monotonic() - clock})
        self.log(record)
        if error:
            if optional and error['Code'] in ABSENT: return None
            raise AwsError(error, record)
        if args[:2] == ('sts', 'get-caller-identity'): self.identity = output
        return output


def verify_object(cli, bucket, key, data, put=None, max_attempts=3, max_seconds=40, sleep=time.sleep):
    checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
    deadline = time.monotonic() + max_seconds
    def remaining():
        value = deadline - time.monotonic()
        if value <= 0: raise RuntimeError('S3 verification deadline exceeded')
        return min(15, value)
    with tempfile.TemporaryDirectory(prefix='elyum-s3-read-') as temporary:
        target = Path(temporary) / 'object'
        for attempt in range(1, max_attempts + 1):
            try:
                head = cli.call('s3api', 'head-object', '--bucket', bucket, '--key', key, '--checksum-mode', 'ENABLED', timeout=remaining(), context={'verificationAttempt': attempt})
                if head.get('ContentLength') != len(data) or head.get('ChecksumSHA256') != checksum:
                    raise RuntimeError('S3 HEAD size/SHA-256 divergence: ' + key)
                if put and (not put.get('VersionId') or put['VersionId'] != head.get('VersionId')):
                    raise RuntimeError('S3 object version diverged after PUT: ' + key)
                get = cli.call('s3api', 'get-object', '--bucket', bucket, '--key', key, '--checksum-mode', 'ENABLED', str(target), timeout=remaining(), context={'verificationAttempt': attempt})
                if get.get('ContentLength') != len(data) or get.get('ChecksumSHA256') != checksum or target.read_bytes() != data:
                    raise RuntimeError('S3 GET size/SHA-256 divergence: ' + key)
                if head.get('VersionId') != get.get('VersionId'): raise RuntimeError('S3 HEAD/GET version divergence: ' + key)
                receipt = {'key': key, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'versionId': get.get('VersionId'), 'downloadVerifiedAt': now(), 'verificationAttempts': attempt}
                cli.log({'event': 'VERIFIED_OBJECT', **receipt})
                return receipt
            except AwsError as error:
                cli.log({'event': 'VERIFICATION_ATTEMPT_FAILED', 'key': key, 'attempt': attempt, 'code': error.code, 'at': now()})
                if error.code not in {'404', 'NoSuchKey'} or attempt == max_attempts: raise
                delay = min(attempt, max(0, deadline - time.monotonic()))
                if delay <= 0: raise
                sleep(delay)
    raise RuntimeError('S3 verification did not complete')


def verified_upload(cli, file, bucket, key):
    data = Path(file).read_bytes()
    checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
    # Freeze files that can grow during audit/publication (e.g. operation logs).
    with tempfile.TemporaryDirectory(prefix='elyum-s3-write-') as temporary:
        snapshot = Path(temporary) / 'body'; snapshot.write_bytes(data)
        put = cli.call('s3api', 'put-object', '--bucket', bucket, '--key', key, '--body', str(snapshot), '--checksum-algorithm', 'SHA256', '--checksum-sha256', checksum, '--server-side-encryption', 'AES256', timeout=30)
        if put.get('ChecksumSHA256') != checksum: raise RuntimeError('S3 PUT checksum mismatch: ' + key)
        return verify_object(cli, bucket, key, data, put)


if __name__ == '__main__':
    # Used by the guest's aws wrapper; stderr contains only sanitized errors.
    try:
        cli = AuditedCli(os.environ['ELYUM_AWS_AUDIT_LOG'])
        if sys.argv[1:2] == ['verified-upload']:
            result = verified_upload(cli, *sys.argv[2:])
        else: result = cli.call(*sys.argv[1:])
        print(json.dumps(result))
    except Exception as error:
        print(safe_error(str(error)), file=sys.stderr)
        sys.exit(1)

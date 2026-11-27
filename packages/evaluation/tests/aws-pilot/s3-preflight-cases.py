"""Deterministic verification and credential-safe response audit regression cases."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts/aws-pilot'))
from aws_trace import AuditedCli, AwsError, metadata, verified_upload

class FakeCli:
    def __init__(self, root, missing=0, corrupt=False, transport=False):
        self.root = root;self.missing = missing;self.corrupt = corrupt;self.transport = transport;self.events = [];self.calls = [];self.data = b''
    def log(self, data): self.events.append(data)
    def call(self, *args, **kwargs):
        self.calls.append(args)
        operation = args[1]
        if self.transport: raise AwsError({'Code':'TRANSPORT_ERROR','Message':'Simulated connection failure'}, {})
        if operation == 'put-object': self.data = Path(args[args.index('--body')+1]).read_bytes()
        if operation == 'head-object' and self.missing:
            self.missing -= 1
            raise AwsError({'Code':'404','Message':'Not Found'}, {'httpResponses':[{'httpStatus':404}]})
        data = b'wrong' if self.corrupt and operation == 'get-object' else self.data
        if operation == 'get-object': Path(args[-1]).write_bytes(data)
        return {'ChecksumSHA256':base64.b64encode(hashlib.sha256(self.data).digest()).decode(),'ContentLength':len(self.data),'VersionId':'v1'}

class Preflight(unittest.TestCase):
    def exercise(self, **options):
        root = tempfile.TemporaryDirectory();self.addCleanup(root.cleanup)
        file = Path(root.name)/'local';file.write_bytes(b'payload')
        cli = FakeCli(root.name, **options)
        return cli, file
    def test_success(self):
        cli, file = self.exercise();result = verified_upload(cli, file, 'bucket', 'key')
        self.assertEqual(result['verificationAttempts'], 1)
        self.assertEqual([c[1] for c in cli.calls], ['put-object','head-object','get-object'])
    def test_transient_404_is_retained_then_object_is_verified_without_repeating_put(self):
        cli, file = self.exercise(missing=1)
        result = verified_upload(cli, file, 'bucket', 'key')
        self.assertEqual(result['verificationAttempts'], 2)
        self.assertEqual(sum(c[1]=='put-object' for c in cli.calls),1)
        self.assertEqual(cli.events[0]['code'],'404')
    def test_persistent_404_fails_after_three_attempts(self):
        cli, file = self.exercise(missing=10)
        with self.assertRaises(AwsError): verified_upload(cli, file, 'bucket', 'key')
        self.assertEqual(sum(c[1]=='head-object' for c in cli.calls),3)
        self.assertEqual(len(cli.events),3)
    def test_divergent_get_fails_without_retry(self):
        cli, file = self.exercise(corrupt=True)
        with self.assertRaisesRegex(RuntimeError,'divergence'): verified_upload(cli, file, 'bucket', 'key')
        self.assertEqual(len(cli.calls),3)
    def test_exhausted_transport_boundary_is_not_verified(self):
        cli, file = self.exercise(transport=True)
        with self.assertRaisesRegex(AwsError,'TRANSPORT_ERROR'): verified_upload(cli, file, 'bucket', 'key')
        self.assertEqual(len(cli.calls),1)
    def test_debug_secrets_are_discarded_but_http_ids_errors_and_version_are_retained(self):
        debug = '''Authorization: SECRET_SENTINEL\nX-Amz-Security-Token: TOKEN_SENTINEL\nhttps://s3.us-east-1.amazonaws.com:443 "HEAD /key HTTP/1.1" 404 0
Response headers: {'x-amz-request-id':'request-1','x-amz-id-2':'extended-1','x-amz-version-id':'version-1','Authorization':'SECRET_SENTINEL'}
aws: [ERROR]: An error occurred (404) when calling the HeadObject operation: Not Found
'''
        with tempfile.TemporaryDirectory() as root:
            log = Path(root)/'audit'
            cli = AuditedCli(log, profile='default', run=lambda *a,**kw: subprocess.CompletedProcess(a,254,'',debug))
            with self.assertRaises(AwsError): cli.call('s3api','head-object','--bucket','bucket','--key','key')
            text=log.read_text();self.assertNotIn('SECRET_SENTINEL',text);self.assertNotIn('TOKEN_SENTINEL',text)
            event=json.loads(text);self.assertEqual(event['httpResponses'][0]['httpStatus'],404)
            self.assertEqual(event['httpResponses'][0]['headers']['x-amz-request-id'],'request-1')
            self.assertEqual(event['error']['Code'],'404');self.assertIn('startedAt',event);self.assertIn('endedAt',event)
    def test_cli_retry_annotation_keeps_404_typed_for_bounded_read_retry(self):
        _, error = metadata('An error occurred (404) when calling the HeadObject operation (reached max retries: 0): Not Found', 254)
        self.assertEqual(error['Code'],'404')
        self.assertEqual(error['Message'],'Not Found')
    def test_process_timeout_records_transport_without_http_fabrication(self):
        def timeout(*args,**kwargs): raise subprocess.TimeoutExpired('aws',10)
        with tempfile.TemporaryDirectory() as root:
            cli=AuditedCli(Path(root)/'audit',run=timeout)
            with self.assertRaises(AwsError): cli.call('s3api','head-object')
            events=[json.loads(line) for line in (Path(root)/'audit').read_text().splitlines() if json.loads(line).get('command')];self.assertEqual(len(events),3)
            for event in events:self.assertEqual(event['httpResponses'],[]);self.assertEqual(event['error']['Code'],'TRANSPORT_ERROR')

class Wire:
    def __init__(self, operation, count=1, code='TRANSPORT_ERROR', corrupt=False, mutate=None, version_mismatch=False):
        self.operation=operation;self.left=count;self.code=code;self.corrupt=corrupt;self.calls=[];self.data=b'';self.version=0;self.put_bodies=[];self.mutate=mutate;self.version_mismatch=version_mismatch
    def __call__(self, command, **kwargs):
        op=command[command.index('s3api')+1];self.calls.append(op)
        if op=='put-object':
            self.data=Path(command[command.index('--body')+1]).read_bytes();self.put_bodies.append(self.data);self.version+=1
            if self.mutate:self.mutate.write_bytes(b'changed after first upload')
        if op==self.operation and self.left:
            self.left-=1
            if self.code=='TRANSPORT_ERROR':return subprocess.CompletedProcess(command,255,'','Could not connect to endpoint URL: https://example.invalid')
            return subprocess.CompletedProcess(command,254,'',"https://example.invalid:443 \"HEAD / HTTP/1.1\" 403 0\nResponse headers: {'x-amz-request-id':'denied-request'}\nAn error occurred (AccessDenied) when calling the HeadObject operation: Access Denied")
        if op=='get-object':Path(command[-1]).write_bytes(b'wrong' if self.corrupt else self.data)
        row={'VersionId':'v'+str(self.version),'ChecksumSHA256':base64.b64encode(hashlib.sha256(self.data).digest()).decode(),'ContentLength':len(self.data)}
        if self.version_mismatch and op=='get-object':row['VersionId']='different'
        return subprocess.CompletedProcess(command,0,json.dumps(row),"https://example.invalid:443 \"POST / HTTP/1.1\" 200 0\nResponse headers: {'x-amz-request-id':'safe-request','x-amz-version-id':'"+row['VersionId']+"'}")

class TransportPolicy(unittest.TestCase):
    def run_case(self, operation, **kwargs):
        root=tempfile.TemporaryDirectory();self.addCleanup(root.cleanup);file=Path(root.name)/'source';file.write_bytes(b'payload');wire=Wire(operation,**kwargs);cli=AuditedCli(Path(root.name)/'audit',profile='default',run=wire)
        return file,wire,cli
    def assert_recovery(self, operation):
        file,wire,cli=self.run_case(operation)
        with patch('aws_trace.time.sleep'): receipt=verified_upload(cli,file,'bucket','key')
        self.assertEqual(wire.calls.count(operation),2);self.assertEqual(receipt['sha256'],hashlib.sha256(b'payload').hexdigest());self.assertEqual(receipt['versionId'],'v'+str(wire.version))
        records=[json.loads(l) for l in cli.logfile.read_text().splitlines()];attempts=[r for r in records if r.get('context',{}).get('operationAttempt')]
        self.assertTrue(any(r.get('error',{}).get('Code')=='TRANSPORT_ERROR' for r in records if r.get('error')))
        self.assertTrue(all('startedAt' in r and 'endedAt' in r and '--bucket' in r['command'] and '--key' in r['command'] for r in attempts))
        self.assertTrue(any(r.get('event')=='TRANSPORT_RETRY_SCHEDULED' for r in records))
    def test_transient_put_recovers_with_same_frozen_bytes(self):self.assert_recovery('put-object')
    def test_transient_head_recovers_without_repeating_put(self):self.assert_recovery('head-object')
    def test_transient_get_recovers_without_repeating_put(self):self.assert_recovery('get-object')
    def test_persistent_transport_is_bounded_and_never_verified(self):
        for op in ['put-object','head-object','get-object']:
            with self.subTest(op=op):
                file,wire,cli=self.run_case(op,count=9)
                with patch('aws_trace.time.sleep'),self.assertRaises(AwsError):verified_upload(cli,file,'bucket','key')
                self.assertEqual(wire.calls.count(op),3)
                self.assertNotIn('VERIFIED_OBJECT',cli.logfile.read_text())
    def test_authorization_is_not_retried_or_verified(self):
        for op in ['put-object','head-object','get-object']:
            with self.subTest(op=op):
                file,wire,cli=self.run_case(op,code='AccessDenied')
                with self.assertRaisesRegex(AwsError,'AccessDenied'):verified_upload(cli,file,'bucket','key')
                self.assertEqual(wire.calls.count(op),1)
    def test_divergent_object_after_recovery_still_fails(self):
        file,wire,cli=self.run_case('head-object',corrupt=True)
        with patch('aws_trace.time.sleep'),self.assertRaisesRegex(RuntimeError,'divergence'):verified_upload(cli,file,'bucket','key')
        self.assertEqual(wire.calls.count('put-object'),1)
    def test_put_retries_cannot_read_mutated_original(self):
        file,wire,cli=self.run_case('put-object');wire.mutate=file
        with patch('aws_trace.time.sleep'):verified_upload(cli,file,'bucket','key')
        self.assertEqual(wire.put_bodies,[b'payload',b'payload'])
    def test_version_divergence_is_not_retried(self):
        file,wire,cli=self.run_case('none',count=0,version_mismatch=True)
        with self.assertRaisesRegex(RuntimeError,'version divergence'):verified_upload(cli,file,'bucket','key')
        self.assertEqual(len(wire.calls),3)
    def test_operation_deadline_includes_calls_and_backoff(self):
        with tempfile.TemporaryDirectory() as root:
            clock=[0.0];timeouts=[]
            def run(command,**kwargs):
                timeouts.append(kwargs['timeout']);clock[0]+=kwargs['timeout'];raise subprocess.TimeoutExpired('aws',kwargs['timeout'])
            cli=AuditedCli(Path(root)/'audit',run=run)
            with patch('aws_trace.time.monotonic',side_effect=lambda:clock[0]),patch('aws_trace.time.sleep',side_effect=lambda seconds:clock.__setitem__(0,clock[0]+seconds)),self.assertRaises(AwsError):
                cli.call('s3api','head-object','--bucket','bucket','--key','key',timeout=40)
            self.assertEqual(timeouts,[15,15,7]);self.assertEqual(clock[0],40)
    def test_policy_does_not_retry_run_instances(self):
        with tempfile.TemporaryDirectory() as root:
            run=lambda command,**kw:subprocess.CompletedProcess(command,255,'','Could not connect')
            cli=AuditedCli(Path(root)/'audit',run=run)
            with self.assertRaises(AwsError):cli.call('ec2','run-instances')
            self.assertEqual(len(cli.logfile.read_text().splitlines()),1)

if __name__ == '__main__': unittest.main()

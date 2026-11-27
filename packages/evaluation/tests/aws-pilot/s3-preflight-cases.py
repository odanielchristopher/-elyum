"""Deterministic verification and credential-safe response audit regression cases."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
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
    def test_transport_failure_is_explicit_and_does_not_repeat_put(self):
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
            event=json.loads((Path(root)/'audit').read_text());self.assertEqual(event['httpResponses'],[]);self.assertEqual(event['error']['Code'],'TRANSPORT_ERROR')

if __name__ == '__main__': unittest.main()

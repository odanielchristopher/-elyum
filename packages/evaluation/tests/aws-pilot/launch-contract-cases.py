"""Native pinned CLI to localhost: same JSON builder and arguments as production."""
import base64
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[2] / 'scripts/aws-pilot'
sys.path.insert(0, str(HERE))
from launch_contract import build_launch_request, launch_arguments, render_script, validate_serialization, LIMIT
from pilotctl import Control

SPEC = {'id':'e3p-contract', 'bucket':'elyum-contract', 'prefix':'pilot/e3p-contract', 'codeSha':'a'*40, 'ami':'ami-0a951420c495183dc', 'subnet':'subnet-09b2c03af6ea43be2', 'assets':{'awscli':{'sha256':'b'*64}}}

class LaunchContract(unittest.TestCase):
    def probe(self, expected, supplied=None, kind='benchmark'):
        with tempfile.TemporaryDirectory() as directory:
            request = Path(directory, 'launch.json'); report = Path(directory, 'proof.json')
            request.write_text(json.dumps(build_launch_request(SPEC, kind, expected if supplied is None else supplied, 'sg-00000000000000000', 'e3p-contract-vm')))
            try:
                result = validate_serialization(request, expected, report)
                self.assertTrue(result['base64HandlerObserved'])
                self.assertEqual(result['requestSha256'], hashlib.sha256(request.read_bytes()).hexdigest())
                self.assertEqual(launch_arguments(request)[-1], 'file://' + str(request.resolve()))
                return result
            except RuntimeError as error:
                return json.loads(report.read_text()) | {'raised': str(error)}

    def test_script_exactly_at_limit_matches_after_single_decode(self):
        result = self.probe('#!/bin/bash\n' + 'x' * (LIMIT-12))
        self.assertEqual(result['state'], 'SUCCEEDED')
        self.assertEqual(result['observations'][0]['observedDecodedBytes'], LIMIT)
        self.assertEqual(result['observations'][0]['observedDecodedSha256'], result['expectedSha256'])
    def test_script_above_limit_reaches_native_serializer_and_fails(self):
        result = self.probe('x' * (LIMIT+1))
        self.assertEqual(result['state'], 'FAILED')
        self.assertEqual(result['observations'][0]['observedDecodedBytes'], LIMIT+1)
        self.assertIn('limit', result['raised'])
    def test_double_encoding_is_rejected_even_when_under_limit(self):
        script = '#!/bin/bash\necho test\n'
        result = self.probe(script, base64.b64encode(script.encode()).decode())
        self.assertEqual(result['state'], 'FAILED')
        self.assertTrue(result['observations'][0]['withinApiLimit'])
        self.assertIn('single decode', result['raised'])
    def test_historical_double_encoding_crosses_api_limit(self):
        result = self.probe('x'*13695, base64.b64encode(b'x'*13695).decode())
        self.assertEqual(result['observations'][0]['observedDecodedBytes'], 18260)
        self.assertFalse(result['observations'][0]['withinApiLimit'])
        self.assertFalse(result['observations'][0]['bytesMatch'])
    def test_rendered_canary_uses_same_production_contract(self):
        result = self.probe(render_script(SPEC, 'canary'), kind='canary')
        self.assertEqual(result['state'], 'SUCCEEDED')
    def test_rendered_benchmark_uses_same_production_contract(self):
        result = self.probe(render_script(SPEC, 'benchmark'))
        self.assertEqual(result['state'], 'SUCCEEDED')
    def test_official_bootstrap_serialization_reserves_full_collection_deadlines(self):
        spec=json.loads((HERE.parents[1] / 'benchmarks/aws-official.json').read_text()) | SPEC
        script=render_script(spec, 'benchmark')
        self.assertIn('--on-active=34200s', script)
        self.assertIn('RuntimeMaxSec=31500s', script)
        self.assertIn('snap refresh --hold=36000s', script)
        self.assertNotIn('__LOCAL_LIMIT', script)
        result=self.probe(script)
        self.assertEqual(result['state'], 'SUCCEEDED')
        self.assertEqual(result['expectedBytes'], len(script.encode()))

    def test_failed_wire_gate_prevents_run_instances(self):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, 'pilot-spec.json').write_text(json.dumps(SPEC))
            control = Control(directory);control.scripts={'benchmark':'#!/bin/bash\ntrue\n'};control.state['securityGroup']='sg-test'
            with patch('pilotctl.validate_serialization', side_effect=RuntimeError('wire failed')), patch.object(control, 'aws') as aws, patch.object(control, 'upload') as upload:
                with self.assertRaisesRegex(RuntimeError, 'wire failed'): control.launch('benchmark')
                aws.assert_not_called();upload.assert_not_called()

if __name__ == '__main__': unittest.main()

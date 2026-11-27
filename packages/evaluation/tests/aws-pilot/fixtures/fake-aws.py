#!/usr/bin/python3
"""Only the S3 APIs exercised by local uploader tests; never contacts AWS."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
args = sys.argv[1:]
operation = args[1]
options = dict(zip(args[2::2], args[3::2]))
root = Path(os.environ['ELYUM_FAKE_S3'])
key = options['--key']
file = root / key
if operation == 'put-object':
    if file.exists() and '--if-none-match' in args:
        print('PreconditionFailed', file=sys.stderr)
        sys.exit(1)
    file.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(options['--body'], file)
elif operation == 'get-object':
    shutil.copyfile(file, args[-1])
checksum = base64.b64encode(hashlib.sha256(file.read_bytes()).digest()).decode()
print(json.dumps({'ChecksumSHA256': checksum, 'ContentLength': file.stat().st_size, 'VersionId': 'test-version'}))

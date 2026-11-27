#!/bin/bash
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive AWS_DEFAULT_REGION=us-east-1 AWS_PAGER='' LC_ALL=C TZ=UTC
export PATH=/opt/elyum-node/bin:/usr/local/bin:/usr/bin:/bin
BUCKET='__BUCKET__'
PREFIX='__PREFIX__'
PILOT_ID='__ID__'
CODE_SHA='__CODE_SHA__'
STAGE=bootstrap
mkdir -p /var/lib/elyum-pilot
exec > >(tee -a /var/log/elyum-pilot.log) 2>&1
# This timer is independent of Node and established before installation.
systemd-run --unit=elyum-local-limit --on-active=170m /sbin/shutdown -h now
finish() {
  code=$?
  trap - EXIT
  if command -v aws >/dev/null 2>&1; then
    timeout 90 aws s3 cp /var/log/elyum-pilot.log "s3://$BUCKET/$PREFIX/control/bootstrap.log" --only-show-errors || true
    if ! aws s3api head-object --bucket "$BUCKET" --key "$PREFIX/terminal.json" >/dev/null 2>&1; then
      PILOT_EXIT_CODE="$code" PILOT_STAGE="$STAGE" PILOT_ID="$PILOT_ID" python3 - <<'PY'
import json,os,datetime
from pathlib import Path
obj={'id':os.environ['PILOT_ID'],'state':'FAILED','reason':'Guest exited during '+os.environ['PILOT_STAGE'],'exitCode':int(os.environ['PILOT_EXIT_CODE']),'endedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
Path('/var/lib/elyum-pilot/bootstrap-terminal.json').write_text(json.dumps(obj,indent=2))
PY
      timeout 90 aws s3 cp /var/lib/elyum-pilot/bootstrap-terminal.json "s3://$BUCKET/$PREFIX/terminal.json" --only-show-errors || true
      printf '# Elyum pilot failed\n\nGuest stage: %s; exit: %s. See control/bootstrap.log and checkpoints.\n' "$STAGE" "$code" >/var/lib/elyum-pilot/bootstrap-summary.md
      timeout 60 aws s3 cp /var/lib/elyum-pilot/bootstrap-summary.md "s3://$BUCKET/$PREFIX/summary.md" --only-show-errors || true
    fi
  fi
  sync
  shutdown -h now
}
trap finish EXIT
apt-get update -qq
apt-get install -y -qq curl ca-certificates unzip git sysstat util-linux python3 xz-utils
curl --fail --location --retry 2 -o /tmp/awscli.zip https://awscli.amazonaws.com/awscli-exe-linux-x86_64-2.42.4.zip
printf '%s  %s\n' '__AWSCLI_SHA256__' /tmp/awscli.zip | sha256sum --check
unzip -q /tmp/awscli.zip -d /tmp/elyum-aws
/tmp/elyum-aws/aws/install --update
aws s3 cp "s3://$BUCKET/$PREFIX/inputs/pilot-spec.json" /var/lib/elyum-pilot/spec.json --only-show-errors
# Verify every externally downloaded executable against the checksums saved before launch.
python3 - <<'PY'
import hashlib,json,urllib.request,subprocess
from pathlib import Path
spec=json.loads(Path('/var/lib/elyum-pilot/spec.json').read_text())
for name,asset in spec['assets'].items():
    target=Path('/tmp/elyum-'+name)
    if name=='awscli':target=Path('/tmp/awscli.zip')
    else:urllib.request.urlretrieve(asset['url'],target)
    if hashlib.sha256(target.read_bytes()).hexdigest()!=asset['sha256']:raise RuntimeError('Asset checksum mismatch: '+name)
    if name=='node':
        Path('/opt/elyum-node').mkdir(exist_ok=True)
        subprocess.run(['tar','-xJf',str(target),'--strip-components=1','-C','/opt/elyum-node'],check=True)
    elif name=='oha':
        target.chmod(0o755)
        subprocess.run(['install','-m','0755',str(target),'/usr/local/bin/oha'],check=True)
PY
npm install --global pnpm@10.28.2
aws --version
node --version
pnpm --version
oha --version
pidstat -V
lscpu --version
STAGE=build
aws s3 cp "s3://$BUCKET/$PREFIX/inputs/source.tar.gz" /var/lib/elyum-pilot/source.tar.gz --only-show-errors
# Bundle integrity is checked against the prelaunch record before executing it.
EXPECTED_BUNDLE_SHA=$(python3 -c 'import json; print(json.load(open("/var/lib/elyum-pilot/spec.json"))["bundleSha256"])')
printf '%s  %s\n' "$EXPECTED_BUNDLE_SHA" /var/lib/elyum-pilot/source.tar.gz | sha256sum --check
mkdir -p /opt/elyum
tar --no-same-owner -xzf /var/lib/elyum-pilot/source.tar.gz -C /opt/elyum
cd /opt/elyum
test "$(git rev-parse HEAD)" = "$CODE_SHA"
pnpm install --frozen-lockfile
pnpm --filter @elyum/evaluation... build
# Functional gates are outside the measured window.
pnpm --filter @elyum/evaluation test:ci
pnpm --filter @elyum/evaluation typecheck
pnpm --filter @elyum/evaluation check:boundaries
pnpm --filter @elyum/evaluation check:manifests
STAGE=armed-check
for attempt in $(seq 1 60); do
  if aws s3api get-object --bucket "$BUCKET" --key "$PREFIX/control/armed.json" /var/lib/elyum-pilot/armed.json >/dev/null 2>&1; then break; fi
  sleep 5
done
test -s /var/lib/elyum-pilot/armed.json
TOKEN=$(curl --fail -sS -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 21600' http://169.254.169.254/latest/api/token)
curl --fail -sS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/dynamic/instance-identity/document >/var/lib/elyum-pilot/identity.json
python3 - <<'PY'
import json
from pathlib import Path
root=Path('/var/lib/elyum-pilot');spec=json.loads((root/'spec.json').read_text());identity=json.loads((root/'identity.json').read_text());armed=json.loads((root/'armed.json').read_text())
assert armed['instanceId']==identity['instanceId']
assert identity['region']=='us-east-1' and identity['instanceType']=='c6i.xlarge'
spec['environment']={'kind':'EC2','ami':identity['imageId'],'instanceId':identity['instanceId'],'instanceType':identity['instanceType'],'availabilityZone':identity['availabilityZone'],'region':identity['region'],'accountId':identity['accountId'],'schedulerDeadline':armed['deadlineAt']}
(root/'runtime-spec.json').write_text(json.dumps(spec,indent=2))
PY
systemctl list-units --type=service --state=running --no-pager >/var/lib/elyum-pilot/services-before.txt
systemctl stop apt-daily.timer apt-daily-upgrade.timer 2>/dev/null || true
systemctl stop unattended-upgrades.service 2>/dev/null || true
# Disallow unattended snap refresh during the pilot, while keeping SSM available.
snap refresh --hold=3h 2>/dev/null || true
dpkg-query -W >/var/lib/elyum-pilot/dpkg-versions.txt
aws s3 cp /var/lib/elyum-pilot/identity.json "s3://$BUCKET/$PREFIX/control/identity.json" --only-show-errors
aws s3 cp /var/lib/elyum-pilot/services-before.txt "s3://$BUCKET/$PREFIX/control/services-before.txt" --only-show-errors
aws s3 cp /var/lib/elyum-pilot/dpkg-versions.txt "s3://$BUCKET/$PREFIX/control/dpkg-versions.txt" --only-show-errors
STAGE=pilot
# The benchmark cannot start until installation/build and the external deadline are complete.
systemd-run --unit=elyum-benchmark --property=Type=exec --property=KillMode=control-group \
  --property=RuntimeMaxSec=150m --property=TimeoutStopSec=180 --wait --pipe \
  --working-directory=/opt/elyum --setenv=PATH="$PATH" --setenv=AWS_DEFAULT_REGION=us-east-1 \
  --setenv=AWS_PAGER= --setenv=LC_ALL=C --setenv=TZ=UTC \
  /opt/elyum-node/bin/node packages/evaluation/scripts/aws-pilot/guest.mjs \
  /var/lib/elyum-pilot/runtime-spec.json /var/lib/elyum-pilot/results
STAGE=completed

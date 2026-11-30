#!/usr/bin/env python3
"""Hold a local sleep/lid inhibitor while the AWS pilot controller runs."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import sys
import signal
import time

HERE = Path(__file__).resolve().parent
FLAGS = 'sleep:idle:handle-lid-switch'


def verify_inhibitor(directory, check_only=False):
    directory = Path(directory).resolve()
    who = 'Elyum-E3-' + directory.name
    result = subprocess.run(['systemd-inhibit', '--list', '--no-pager', '--no-legend'], capture_output=True, text=True, check=True, timeout=5)
    active = [line for line in result.stdout.splitlines() if line.split()[0:1] == [who]]
    if not active or not all(token in active[0] for token in [*FLAGS.split(':'), 'block']):
        raise RuntimeError('Local sleep/lid inhibitor is not active; refusing to start controller')
    directory.mkdir(parents=True, exist_ok=True)
    proof = {'state': 'SUCCEEDED', 'observedAt': dt.datetime.now(dt.timezone.utc).isoformat(), 'who': who, 'what': FLAGS, 'mode': 'block', 'activeLock': active, 'checkOnly': check_only, 'controllerPid': os.getpid(), 'settingsChangedPermanently': False}
    (directory / 'controller-inhibitor.json').write_text(json.dumps(proof, indent=2) + '\n')
    return proof


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--directory', required=True)
    parser.add_argument('--check-only', action='store_true')
    parser.add_argument('--probe-seconds', type=int)
    parser.add_argument('--guarded', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.probe_seconds is not None and not 1 <= args.probe_seconds <= 60: raise RuntimeError('Probe duration must be between 1 and 60 seconds')
    directory = Path(args.directory).resolve()
    who = 'Elyum-E3-' + directory.name
    if not args.guarded:
        command = ['systemd-inhibit', '--what=' + FLAGS, '--mode=block', '--who=' + who, '--why=Keep the E3 pilot controller awake until finalization', sys.executable, str(Path(__file__).resolve()), '--directory', str(directory), '--guarded']
        if args.check_only: command.append('--check-only')
        if args.probe_seconds is not None: command += ['--probe-seconds', str(args.probe_seconds)]
        os.execvp(command[0], command)
    proof = verify_inhibitor(directory, args.check_only)
    if args.check_only:
        print(json.dumps(proof));return
    if args.probe_seconds is not None:
        stopping = False
        def stop(signum, frame):
            nonlocal stopping
            stopping = True
        signal.signal(signal.SIGTERM, stop)
        deadline = time.monotonic() + args.probe_seconds
        while not stopping and time.monotonic() < deadline:
            (directory / 'controller-probe.json').write_text(json.dumps({'probe': True, 'pid': os.getpid(), 'at': dt.datetime.now(dt.timezone.utc).isoformat(), 'awsOperations': False}))
            time.sleep(.1)
        return
    os.execv(sys.executable, [sys.executable, str(HERE / 'pilotctl.py'), 'run', '--directory', str(directory)])


if __name__ == '__main__': main()

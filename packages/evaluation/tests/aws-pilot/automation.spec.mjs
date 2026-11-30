import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { parseCsv, selectAffinity } from '../../scripts/aws-pilot/guest.mjs';
import { verifyReceipt } from '../../scripts/aws-pilot/storage.mjs';
import { buildPlan } from '../../scripts/performance/schedule.mjs';

describe('AWS pilot safety contracts', () => {
  it('should balance treatment positions across a small single-repetition pilot', () => {
    const plan = buildPlan({
      seed: 20261127,
      repetitions: 1,
      pilotBalancedOrder: true,
      concurrency: { B1: [1, 4, 16, 64], B2: [1, 4, 16, 64], B3: [1] },
    });
    for (const treatment of ['EF', 'FN', 'EE', 'EN']) {
      const counts = [0, 1, 2, 3].map(
        (position) =>
          plan.filter(
            (row, index) =>
              row.treatment === treatment && index % 4 === position,
          ).length,
      );
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
  });
  it('should retain quoted commas and multiline failure reasons', () => {
    expect(parseCsv('"id","reason"\n"1","line one,\nline ""two"""\n')).toEqual([
      ['id', 'reason'],
      ['1', 'line one,\nline "two"'],
    ]);
  });
  it('should keep the server and generator on distinct guest core IDs', () => {
    const result = selectAffinity([
      { cpu: 0, core: 0, socket: 0, online: true },
      { cpu: 1, core: 1, socket: 0, online: true },
      { cpu: 2, core: 0, socket: 0, online: true },
      { cpu: 3, core: 1, socket: 0, online: true },
    ]);
    expect(result).toMatchObject({
      server: '0',
      generator: '1',
      expandedGenerator: '1,3',
      guestCores: [
        [0, 2],
        [1, 3],
      ],
    });
  });
  it('should stop rather than invent physical core independence', () => {
    expect(() =>
      selectAffinity([
        { cpu: 0, core: 0, socket: 0, online: true },
        { cpu: 1, core: 0, socket: 0, online: true },
      ]),
    ).toThrow('INCONCLUSIVE_TOPOLOGY');
  });
  it('should reject corrupt and incomplete uploads', () => {
    const bytes = Buffer.from('pilot data');
    const checksum = createHash('sha256').update(bytes).digest('base64');
    expect(() =>
      verifyReceipt(
        { ChecksumSHA256: checksum, ContentLength: bytes.length },
        bytes,
      ),
    ).not.toThrow();
    expect(() =>
      verifyReceipt(
        { ChecksumSHA256: 'wrong', ContentLength: bytes.length },
        bytes,
      ),
    ).toThrow('S3 checksum');
    expect(() =>
      verifyReceipt({ ChecksumSHA256: checksum, ContentLength: 1 }, bytes),
    ).toThrow('S3 checksum');
  });
});

// Exercise subprocess invocation, tar packaging and transfer verification without an AWS account.
describe('AWS checkpoint delivery', () => {
  it('should package, verify and retrieve a closed block before acknowledging it', async () => {
    const { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } =
      await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { uploadCheckpoint, uploadFile } =
      await import('../../scripts/aws-pilot/storage.mjs');
    const temporary = await mkdtemp(path.join(os.tmpdir(), 'elyum-s3-test-'));
    const previousPath = process.env.PATH;
    const previousStore = process.env.ELYUM_FAKE_S3;
    try {
      const bin = path.join(temporary, 'bin');
      const run = path.join(temporary, 'run');
      await mkdir(bin);
      await mkdir(path.join(run, 'executions', 'one'), { recursive: true });
      await mkdir(path.join(run, 'checkpoints'));
      await copyFile(
        new URL('./fixtures/fake-aws.py', import.meta.url),
        path.join(bin, 'aws'),
      );
      await chmod(path.join(bin, 'aws'), 0o755);
      process.env.PATH = `${bin}:${previousPath}`;
      process.env.ELYUM_FAKE_S3 = path.join(temporary, 'store');
      const bytes = Buffer.from('raw response');
      await writeFile(path.join(run, 'executions/one/raw.stdout'), bytes);
      for (const name of [
        'summary.md',
        'summary.csv',
        'manifest.json',
        'run.json',
      ])
        await writeFile(path.join(run, name), '{}');
      const checkpoint = path.join(run, 'checkpoints/block.json');
      await writeFile(
        checkpoint,
        JSON.stringify({
          blockId: 'block',
          completed: 4,
          files: [
            {
              path: 'executions/one/raw.stdout',
              sha256: createHash('sha256').update(bytes).digest('hex'),
            },
          ],
        }),
      );
      const result = await uploadCheckpoint({
        bucket: 'test',
        prefix: 'pilot/test',
        phase: 'BLOCK',
        directory: run,
        checkpoint,
      });
      expect(result.archive.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(
        JSON.parse(
          await readFile(
            path.join(temporary, 'store/pilot/test/checkpoints/block.json'),
            'utf8',
          ),
        ).archive.sha256,
      ).toBe(result.archive.sha256);
      const immutable = {
        bucket: 'test',
        key: 'pilot/test/immutable',
        file: path.join(run, 'summary.md'),
        immutable: true,
      };
      await uploadFile(immutable);
      await expect(uploadFile(immutable)).resolves.toMatchObject({ bytes: 2 });
      await writeFile(immutable.file, 'changed');
      await expect(uploadFile(immutable)).rejects.toThrow('S3 checksum');
    } finally {
      process.env.PATH = previousPath;
      if (previousStore === undefined) delete process.env.ELYUM_FAKE_S3;
      else process.env.ELYUM_FAKE_S3 = previousStore;
      await rm(temporary, { recursive: true, force: true });
    }
  });
});

describe('AWS campaign publication authority', () => {
  it('should label prepublication snapshots and return only the verified final terminal', async () => {
    const { mkdtemp, readFile, rm } = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { runCampaign } = await import('../../scripts/aws-pilot/guest.mjs');
    const output = await mkdtemp(
      path.join(os.tmpdir(), 'elyum-campaign-test-'),
    );
    const published = [];
    try {
      const result = await runCampaign(
        {
          id: 'e3p-test',
          bucket: 'fake',
          prefix: 'pilot/test',
          plannedExecutions: 44,
          phases: [
            {
              name: 'main',
              config: { seed: 1, repetitions: 1, concurrency: { B3: [1] } },
            },
          ],
        },
        output,
        {
          invoke: async (command) => {
            if (command === 'aws') throw new Error('AccessDenied');
            return JSON.stringify({
              cpus: [
                { cpu: 0, core: 0, socket: 0, online: true },
                { cpu: 1, core: 1, socket: 0, online: true },
                { cpu: 3, core: 1, socket: 0, online: true },
              ],
            });
          },
          runEvaluation: async () => {
            throw new Error('Simulated guest failure');
          },
          uploadFile: async ({ key, file }) => ({
            key,
            sha256: createHash('sha256')
              .update(await readFile(file))
              .digest('hex'),
          }),
          uploadJson: async (destination, data) => {
            published.push({ ...destination, data });
            return {
              sha256: createHash('sha256')
                .update(JSON.stringify(data, null, 2) + '\n')
                .digest('hex'),
            };
          },
        },
      );
      const snapshot = JSON.parse(
        await readFile(path.join(output, 'campaign.json'), 'utf8'),
      );
      expect(snapshot).toMatchObject({
        state: 'FAILED',
        delivery: 'PENDING',
        artifactRole: 'PRE_PUBLICATION_SNAPSHOT',
        authoritativeArtifact: 'terminal.json',
      });
      expect(result).toMatchObject({
        state: 'FAILED',
        delivery: 'S3_VERIFIED',
        artifactRole: 'FINAL_CAMPAIGN_PUBLICATION',
      });
      expect(result.manifestSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(published.at(-1).key).toBe('pilot/test/terminal.json');
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });
  it('should exercise controller termination and finalizer failures without AWS access', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const result = await promisify(execFile)('python3', [
      new URL('./lifecycle-cases.py', import.meta.url).pathname,
    ]);
    expect(result.stderr).toContain('OK');
  });
});

describe('Audited S3 preflight boundary', () => {
  it('should verify success, transient and persistent 404, divergent data, transport and secret-safe tracing', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const result = await promisify(execFile)('python3', [
      new URL('./s3-preflight-cases.py', import.meta.url).pathname,
    ]);
    expect(result.stderr).toContain('Ran 18 tests');
    expect(result.stderr).toContain('OK');
  }, 20000);
});

describe('Native EC2 launch serialization', () => {
  it('should validate the actual pinned CLI wire contract, limits and double encoding before launch', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const result = await promisify(execFile)('python3', [
      new URL('./launch-contract-cases.py', import.meta.url).pathname,
    ]);
    expect(result.stderr).toContain('Ran 8 tests');
    expect(result.stderr).toContain('OK');
  }, 30000);
});

describe('Official guest handoff', () => {
  it('should pass the exact reviewed config and approval without adding runtime identity to its hash', async () => {
    const { mkdtemp, readFile, rm } = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { runCampaign } = await import('../../scripts/aws-pilot/guest.mjs');
    const template = JSON.parse(
      await readFile(
        new URL('../../benchmarks/aws-official.json', import.meta.url),
        'utf8',
      ),
    );
    const output = await mkdtemp(
      path.join(os.tmpdir(), 'elyum-official-fixture-'),
    );
    const approval = { TEST_FIXTURE_ONLY: true };
    const environment = { TEST_FIXTURE_ONLY: true };
    let handoff;
    try {
      const result = await runCampaign(
        {
          ...template,
          id: 'fixture',
          bucket: 'fake',
          prefix: 'test-only',
          approval,
          environment,
        },
        output,
        {
          invoke: async (command) => {
            if (command === 'aws') throw new Error('AccessDenied');
            return JSON.stringify({
              cpus: [
                { cpu: 0, core: 0, socket: 0, online: true },
                { cpu: 1, core: 1, socket: 0, online: true },
                { cpu: 2, core: 0, socket: 0, online: true },
                { cpu: 3, core: 1, socket: 0, online: true },
              ],
            });
          },
          runEvaluation: async (config, options) => {
            handoff = { config, options };
            throw new Error('TEST_ONLY: no measurement');
          },
          uploadFile: async () => ({ sha256: 'fixture' }),
          uploadJson: async () => ({ sha256: 'fixture' }),
        },
      );
      expect(handoff.config).toEqual(template.phases[0].config);
      expect(handoff.config.environment).toBeUndefined();
      expect(handoff.options).toMatchObject({
        mode: 'collect',
        approval,
        environment,
      });
      expect(result.counts).toEqual({
        planned: 200,
        valid: 0,
        invalid: 0,
        notRun: 200,
      });
      expect(result.state).toBe('FAILED');
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });
});

describe('Persistent local controller', () => {
  it('should detach safely, preserve failures and restore local settings without AWS operations', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const result = await promisify(execFile)('python3', [
      new URL('./persistent-cases.py', import.meta.url).pathname,
    ]);
    expect(result.stderr).toContain('Ran 13 tests');
    expect(result.stderr).toContain('OK');
  });
});

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  checkpointFiles,
  json,
  readJson,
  startProcess,
  stopProcess,
} from '../../scripts/performance/io.mjs';
import {
  parseOha,
  parsePidstat,
  validateMetrics,
} from '../../scripts/performance/metrics.mjs';
import { generateReport } from '../../scripts/performance/report.mjs';
import {
  checkApproval,
  runEvaluation,
} from '../../scripts/performance/runner.mjs';
import {
  SCENARIOS,
  verifyResponses,
} from '../../scripts/performance/scenarios.mjs';
import {
  buildPlan,
  validateConfig,
} from '../../scripts/performance/schedule.mjs';

const temporary = [];
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});
const config = {
  seed: 20261127,
  repetitions: 10,
  warmupSeconds: 30,
  measureSeconds: 60,
  timeoutSeconds: 2,
  maxDurationSeconds: 36000,
  concurrency: { B1: [1, 4], B2: [1, 4], B3: [1] },
  generatorCpuCapacity: 1,
  maxGeneratorCpuPercent: 90,
  containment: { maxStealPercent: 1, maxCpuPressurePercent: 20 },
  versions: {
    node: '24.15.0',
    oha: 'oha 1.17.0',
    pidstat: 'sysstat version 12.6.1',
    utilLinux: 'lscpu from util-linux 2.39.3',
  },
};
const short = {
  ...config,
  repetitions: 1,
  warmupSeconds: 0,
  measureSeconds: 3,
  concurrency: { B3: [1] },
};
function oha(status = 400, extra = {}) {
  return JSON.stringify({
    summary: { total: 3, requestsPerSec: 10, average: 0.001 },
    latencyPercentiles: { p50: 0.001, p95: 0.002, p99: 0.003 },
    statusCodeDistribution: { [status]: 30 },
    errorDistribution: {},
    ...extra,
  });
}
function pidstat(times = [1001, 1002, 1003], generatorCpu = 30) {
  return (
    '# Time UID PID %usr %system %guest %wait %CPU CPU minflt/s majflt/s VSZ RSS %MEM Command\n' +
    times
      .flatMap((time, i) => [
        `${time} 1000 10 1 1 0 0 40 0 0 0 100 200 0 node`,
        `${time} 1000 20 1 1 0 0 ${generatorCpu} 0 0 0 100 ${100 + i * 10} 0 oha`,
      ])
      .join('\n')
  );
}
const timing = { startedEpochMs: 1000500, endedEpochMs: 1003500 };
const metrics = () => ({
  ...parseOha(oha(), 400),
  ...parsePidstat(pidstat(), { serverPid: 10, generatorPid: 20, seconds: 3 }),
  stealPercent: 0,
  cpuPressurePercent: 0,
});
async function directory() {
  const value = await mkdtemp(path.join(os.tmpdir(), 'elyum-executor-test-'));
  temporary.push(value);
  return value;
}

describe('E3 execution design', () => {
  it('should generate 200 seeded, adjacent and balanced executions', () => {
    // Arrange / Act
    const plan = buildPlan(config);
    // Assert
    expect(plan).toHaveLength(200);
    expect(plan).toEqual(buildPlan(config));
    expect(plan).not.toEqual(buildPlan({ ...config, seed: 5 }));
    for (const scenario of ['B1', 'B2', 'B3']) {
      for (const level of config.concurrency[scenario].keys()) {
        const blocks = plan.filter(
          (row) => row.scenario === scenario && row.level === level,
        );
        expect(blocks.filter((row) => row.treatment === 'EF')).toHaveLength(10);
        const groups = Array.from({ length: 10 }, (_, i) =>
          blocks.slice(i * 4, i * 4 + 4),
        );
        expect(
          groups.filter((group) => group[0].pairId.endsWith('fastify')),
        ).toHaveLength(5);
        for (const [a, b] of [
          ['EF', 'FN'],
          ['EE', 'EN'],
        ]) {
          expect(
            groups.filter(
              (group) =>
                group.findIndex((row) => row.treatment === a) <
                group.findIndex((row) => row.treatment === b),
            ),
          ).toHaveLength(5);
          for (const group of groups)
            expect(
              Math.abs(
                group.findIndex((row) => row.treatment === a) -
                  group.findIndex((row) => row.treatment === b),
              ),
            ).toBe(1);
        }
      }
    }
  });
  it('should refuse final collection with short durations or undefined pilot criteria', () => {
    expect(() => validateConfig(config, 'collect')).not.toThrow();
    expect(() => validateConfig(short, 'collect')).toThrow('200-execution');
    expect(() =>
      validateConfig({ ...config, containment: {} }, 'collect'),
    ).toThrow('pilot');
  });
  it('should refuse collection without an explicit human review record', async () => {
    await expect(checkApproval(config, null, {})).rejects.toThrow(
      'Human review',
    );
    await expect(
      checkApproval(
        config,
        {
          approved: true,
          reviewedBy: 'reviewer',
          reviewedAt: '2026-11-27',
          pilotRunId: 'pilot-test',
          automationHash: 'test-only',
        },
        {},
      ),
    ).rejects.toThrow('Approval mismatch');
  });
});

describe('E3 raw metric validation', () => {
  it('should include expected B3 400 responses in throughput and latency', () => {
    expect(parseOha(oha(), 400)).toMatchObject({
      expectedResponses: 30,
      transportErrors: 0,
      unexpectedStatuses: 0,
      meanLatencyMs: 1,
      p95Ms: 2,
      bodyAndHeadersDuringLoad: 'NOT_OBSERVED_BY_OHA',
    });
  });
  it('should fail on unexpected statuses and transport errors separately', () => {
    expect(() =>
      validateMetrics(
        { ...metrics(), ...parseOha(oha(500), 400) },
        short,
        timing,
      ),
    ).toThrow('status=30');
    expect(() =>
      validateMetrics({ ...metrics(), transportErrors: 1 }, short, timing),
    ).toThrow('transport=1');
    expect(() => parseOha('{broken', 400)).toThrow();
    expect(() => parseOha(oha(400, { latencyPercentiles: {} }), 400)).toThrow(
      'p50',
    );
  });
  it('should fail on generator saturation and symmetric VM contention criteria', () => {
    expect(() =>
      validateMetrics({ ...metrics(), generatorCpuPercent: 95 }, short, timing),
    ).toThrow('Generator saturation');
    expect(() =>
      validateMetrics({ ...metrics(), stealPercent: 2 }, short, timing),
    ).toThrow('VM contention');
    expect(() => validateMetrics(metrics(), short, timing)).not.toThrow();
  });
  it('should reject missing, duplicate and uncovered pidstat samples', () => {
    expect(() =>
      parsePidstat(pidstat([1001, 1003]), {
        serverPid: 10,
        generatorPid: 20,
        seconds: 3,
      }),
    ).toThrow('Lost pidstat');
    expect(() =>
      parsePidstat(pidstat([1001, 1001]), {
        serverPid: 10,
        generatorPid: 20,
        seconds: 3,
      }),
    ).toThrow('Lost pidstat');
    expect(() =>
      parsePidstat('', { serverPid: 10, generatorPid: 20, seconds: 3 }),
    ).toThrow('Lost pidstat');
    expect(() =>
      validateMetrics(metrics(), short, { ...timing, endedEpochMs: 1006000 }),
    ).toThrow('boundaries');
  });
});

describe('E3 response controls', () => {
  it.each([
    ['content-type', 'text/plain'],
    ['x-request-source', 'unexpected'],
  ])('should reject a normative %s header mismatch', async (header, value) => {
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.setHeader('x-request-source', 'evaluation');
      response.setHeader(header, value);
      response.end(JSON.stringify(SCENARIOS.B1.body));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await expect(
        verifyResponses(`http://127.0.0.1:${server.address().port}`),
      ).rejects.toThrow('Response mismatch for B1');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
  it('should fail explicitly on a real transport reset', async () => {
    const server = createServer((request) => request.socket.destroy());
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await expect(
        verifyResponses(`http://127.0.0.1:${server.address().port}`, 1000),
      ).rejects.toThrow('fetch failed');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
  it('should reject an actual HTTP body mismatch outside load', async () => {
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.setHeader('x-request-source', 'evaluation');
      response.end('{"changed":true}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await expect(
        verifyResponses(`http://127.0.0.1:${server.address().port}`),
      ).rejects.toThrow('Response mismatch for B1');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
  it('should accept exact normative bodies and headers including B3', async () => {
    const server = createServer((request, response) => {
      let raw = '';
      request.on('data', (data) => {
        raw += data;
      });
      request.on('end', () => {
        const scenario =
          request.url === '/health'
            ? SCENARIOS.B1
            : raw.includes('invalid-customer-id')
              ? SCENARIOS.B3
              : SCENARIOS.B2;
        response.writeHead(scenario.status, {
          'content-type': 'application/json; charset=utf-8',
          'x-request-source': 'evaluation',
        });
        response.end(JSON.stringify(scenario.body));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      expect(
        (await verifyResponses(`http://127.0.0.1:${server.address().port}`)).B3
          .status,
      ).toBe(400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('E3 failure lifecycle and reports', () => {
  it('should keep checkpoint references valid when derived reports change', () => {
    const files = [
      'config.json',
      'plan.json',
      'metadata.json',
      'executions/001/measurement-oha.stdout',
      'executions/001/execution.json',
      'run.json',
      'summary.md',
      'summary.csv',
      'manifest.json',
      'terminal.json',
    ].map((file) => ({ path: file }));
    expect(checkpointFiles(files).map((file) => file.path)).toEqual([
      'config.json',
      'plan.json',
      'metadata.json',
      'executions/001/measurement-oha.stdout',
      'executions/001/execution.json',
    ]);
  });
  it('should await and record checkpoint delivery failures without claiming upload success', async () => {
    const outputRoot = await directory();
    const result = await runEvaluation(
      {
        ...short,
        tools: { oha: '/missing-oha', pidstat: 'pidstat' },
        versions: {},
      },
      {
        outputRoot,
        onCheckpoint: async ({ phase }) => {
          expect(phase).toBe('FINAL');
          throw new Error('Simulated upload denied');
        },
      },
    );
    expect(result.state).toBe('FAILED');
    expect(result.delivery).toBe('EXTERNAL_HOOK_FAILED');
    expect(
      (await readJson(path.join(result.directory, 'terminal.json'))).state,
    ).toBe('FAILED');
    expect(
      await readFile(path.join(result.directory, 'summary.md'), 'utf8'),
    ).toContain('Simulated upload denied');
  });
  it('should bound checkpoint hooks that never complete', async () => {
    const outputRoot = await directory();
    const result = await runEvaluation(
      {
        ...short,
        checkpointTimeoutSeconds: 0.01,
        tools: { oha: '/missing-oha', pidstat: 'pidstat' },
        versions: {},
      },
      { outputRoot, onCheckpoint: () => new Promise(() => {}) },
    );
    expect(result.state).toBe('FAILED');
    expect(result.reason).toContain('Checkpoint hook timeout');
  });
  it('should preserve a readable failed report when a tool is unavailable', async () => {
    const outputRoot = await directory();
    const result = await runEvaluation(
      {
        ...short,
        tools: { oha: '/missing-oha', pidstat: 'pidstat' },
        versions: {},
      },
      { outputRoot },
    );
    expect(result.state).toBe('FAILED');
    expect(
      await readFile(path.join(result.directory, 'summary.md'), 'utf8'),
    ).toContain('Tool not found');
    expect(
      (await readJson(path.join(result.directory, 'manifest.json'))).counts,
    ).toEqual({ planned: 4, valid: 0, invalid: 0, notRun: 4 });
    const first = await readFile(
      path.join(result.directory, 'summary.csv'),
      'utf8',
    );
    await generateReport(result.directory);
    expect(
      await readFile(path.join(result.directory, 'summary.csv'), 'utf8'),
    ).toBe(first);
  });
  it('should preserve an incomplete report when interrupted before execution', async () => {
    const outputRoot = await directory();
    const controller = new AbortController();
    controller.abort();
    const result = await runEvaluation(
      {
        ...short,
        tools: { oha: '/missing', pidstat: 'pidstat' },
        versions: {},
      },
      { outputRoot, signal: controller.signal },
    );
    expect(result.state).toBe('INCOMPLETE');
  });
  it('should terminate and reap child processes after cleanup', async () => {
    const output = await directory();
    const proc = await startProcess(
      process.execPath,
      ['-e', 'setInterval(()=>{},1000)'],
      output,
      'child',
    );
    await stopProcess(proc);
    expect((await proc.done).signal).toBe('SIGTERM');
  });
  it('should retain all planned rows and regenerate paired effects from raw artifacts', async () => {
    // Arrange
    const output = await directory();
    const plan = buildPlan(short);
    await Promise.all([
      json(path.join(output, 'config.json'), short),
      json(path.join(output, 'plan.json'), plan),
      json(path.join(output, 'run.json'), {
        id: 'pilot-fixture',
        mode: 'pilot',
        state: 'INCOMPLETE',
      }),
    ]);
    const { mkdir } = await import('node:fs/promises');
    for (const item of plan) {
      const executionDirectory = path.join(output, 'executions', item.id);
      await mkdir(executionDirectory, { recursive: true });
      await json(path.join(executionDirectory, 'execution.json'), {
        ...item,
        state: 'VALID',
        serverPid: 10,
        generatorPid: 20,
        timing,
        beforeVerified: true,
        afterVerified: true,
      });
      const controls = Object.fromEntries(
        Object.entries(SCENARIOS).map(([name, scenario]) => [
          name,
          {
            status: scenario.status,
            contentType: 'application/json',
            source: 'evaluation',
            body: JSON.stringify(scenario.body),
          },
        ]),
      );
      await json(
        path.join(executionDirectory, 'responses-before.json'),
        controls,
      );
      await json(
        path.join(executionDirectory, 'responses-after.json'),
        controls,
      );
      await writeFile(
        path.join(executionDirectory, 'measurement-oha.stdout'),
        oha(),
      );
      await writeFile(
        path.join(executionDirectory, 'measurement-pidstat.stdout'),
        pidstat(),
      );
      await json(path.join(executionDirectory, 'contention-before.json'), {
        epochMs: 1000500,
        stat: 'cpu 100 0 0 100 0 0 0 0',
        pressure: 'some avg10=0 total=0',
      });
      await json(path.join(executionDirectory, 'contention-after.json'), {
        epochMs: 1003500,
        stat: 'cpu 200 0 0 200 0 0 0 0',
        pressure: 'some avg10=0 total=0',
      });
    }
    // Act / Assert
    const manifest = await generateReport(output);
    expect(manifest.counts.valid).toBe(4);
    expect(manifest.pairedEffects).toHaveLength(2);
    expect(manifest.pairedEffects[0].metrics.throughput.relative).toBe(0);
    expect(
      (await readFile(path.join(output, 'summary.csv'), 'utf8'))
        .trim()
        .split('\n'),
    ).toHaveLength(5);
    await writeFile(
      path.join(output, 'executions', plan[0].id, 'measurement-oha.stdout'),
      '{}',
    );
    await expect(generateReport(output)).rejects.toThrow(
      'Raw-data integrity failed',
    );
  });
});

describe('E3 monotonic sampling window', () => {
  const traced = (
    offsets,
    rawTimes = offsets.map((x) => Math.floor(1000 + x)),
  ) => {
    const anchor = 1000000000000n;
    const trace = offsets.map((offset, i) => ({
      timestamp: rawTimes[i],
      pids: [10, 20],
      receivedMonotonicNs: String(anchor + BigInt(Math.round(offset * 1e9))),
    }));
    return () =>
      parsePidstat(pidstat(rawTimes), {
        serverPid: 10,
        generatorPid: 20,
        seconds: 3,
        loadSeconds: 3.004307992,
        trace,
        timing: {
          schemaVersion: 2,
          execAnchor: { executing: true, monotonicNs: String(anchor) },
          endedMonotonicNs: String(anchor + 3689000000n),
        },
      });
  };
  it('should exclude output/exit overhead and accept normal timestamp quantization', () => {
    // The last integer timestamp can be >1.5s from process close without losing a report.
    const result = traced(
      [-0.01, 0.99, 1.99, 2.99],
      [1000, 1001, 1003, 1004],
    )();
    expect(result.sampleCount).toBe(3);
    expect(result.coverage.postLoadSeconds).toBeCloseTo(0.684692008);
    expect(result.coverage.lastOffsetSeconds).toBe(2.99);
  });
  it.each([1.499999, 1.5])(
    'should accept a measured interval of %s seconds at the existing limit',
    (gap) => {
      expect(traced([-0.01, gap - 0.01, 2.49])).not.toThrow();
    },
  );
  it('should reject an interval just beyond the limit without rounding it away', () => {
    expect(traced([-0.01, 1.490001, 2.49])).toThrow('monotonic gap');
  });
  it('should reject an actually missing internal report and missing tail coverage', () => {
    expect(traced([-0.01, 0.99, 2.99])).toThrow('monotonic gap');
    expect(traced([-0.01, 0.99, 1.49])).toThrow('boundaries');
  });
  it('should reject missing baseline and mismatched raw/trace inventories', () => {
    expect(traced([0.1, 1.1, 2.1])).toThrow('baseline');
    const result = traced([-0.01, 0.99, 1.99, 2.99])();
    expect(result.coverage.clock).toBe('MONOTONIC_RECEIPT');
    expect(() =>
      parsePidstat(pidstat(), {
        serverPid: 10,
        generatorPid: 20,
        seconds: 3,
        trace: [],
        timing: { schemaVersion: 2, execAnchor: { executing: true } },
      }),
    ).toThrow('trace');
  });
  it('should preserve the historical validation path rather than reclassify old attempts', () => {
    expect(() =>
      validateMetrics(metrics(), short, { ...timing, endedEpochMs: 1004552 }),
    ).toThrow('boundaries');
  });
});

describe('Reviewed official execution package', () => {
  const load = async () =>
    JSON.parse(
      await readFile(
        new URL('../../benchmarks/aws-official.json', import.meta.url),
        'utf8',
      ),
    );
  it('should retain exactly 200 positions and balance each pair and host order five times each', async () => {
    const spec = await load();
    const cfg = spec.phases[0].config;
    expect(() => validateConfig(cfg, 'collect')).not.toThrow();
    const plan = buildPlan(cfg);
    expect(plan).toHaveLength(200);
    expect(new Set(plan.map((r) => r.id)).size).toBe(200);
    for (const [scenario, levels] of Object.entries(cfg.concurrency)) {
      for (const concurrency of levels) {
        const rows = plan.filter(
          (r) => r.scenario === scenario && r.concurrency === concurrency,
        );
        for (const t of ['EF', 'FN', 'EE', 'EN'])
          expect(rows.filter((r) => r.treatment === t)).toHaveLength(10);
        const blocks = Array.from({ length: 10 }, (_, i) =>
          rows.slice(i * 4, i * 4 + 4),
        );
        expect(
          blocks.filter((b) => b[0].pairId.endsWith('fastify')),
        ).toHaveLength(5);
        for (const [a, b] of [
          ['EF', 'FN'],
          ['EE', 'EN'],
        ]) {
          expect(
            blocks.filter(
              (r) =>
                r.findIndex((x) => x.treatment === a) <
                r.findIndex((x) => x.treatment === b),
            ),
          ).toHaveLength(5);
          for (const block of blocks)
            expect(
              Math.abs(
                block.findIndex((x) => x.treatment === a) -
                  block.findIndex((x) => x.treatment === b),
              ),
            ).toBe(1);
        }
      }
    }
    expect(() =>
      validateConfig(
        { ...cfg, concurrency: { ...cfg.concurrency, B1: [1, 64] } },
        'collect',
      ),
    ).toThrow('200-execution');
    expect(() =>
      validateConfig({ ...cfg, cpuPressureObservationOnly: false }, 'collect'),
    ).toThrow('pilot');
  });
  it('should preserve all 200 rows after a failed attempt without substituting another execution', async () => {
    const spec = await load();
    const cfg = spec.phases[0].config;
    const plan = buildPlan(cfg);
    const out = await directory();
    const { mkdir } = await import('node:fs/promises');
    await json(path.join(out, 'config.json'), cfg);
    await json(path.join(out, 'plan.json'), plan);
    await json(path.join(out, 'run.json'), {
      id: 'fixture-not-official-data',
      mode: 'test',
      state: 'FAILED',
    });
    const attempt = path.join(out, 'executions', plan[0].id);
    await mkdir(attempt, { recursive: true });
    await json(path.join(attempt, 'execution.json'), {
      ...plan[0],
      state: 'INVALID',
      reason: 'Simulated tool failure',
    });
    const first = await generateReport(out);
    expect(first.counts).toEqual({
      planned: 200,
      valid: 0,
      invalid: 1,
      notRun: 199,
    });
    expect(
      first.pairedEffects.filter((p) => p.state === 'INCOMPLETE'),
    ).toHaveLength(100);
    const csv = await readFile(path.join(out, 'summary.csv'), 'utf8');
    expect(csv.trim().split('\n')).toHaveLength(201);
    await generateReport(out);
    expect(await readFile(path.join(out, 'summary.csv'), 'utf8')).toBe(csv);
  });
  it('should keep 200 explicit states even when report publication encounters malformed inputs', async () => {
    const cfg = (await load()).phases[0].config;
    const outputRoot = await directory();
    const result = await runEvaluation(
      {
        ...cfg,
        versions: {},
        tools: { oha: process.execPath, pidstat: 'pidstat' },
      },
      {
        mode: 'pilot',
        outputRoot,
        onCheckpoint: async (event) => {
          if (event.phase === 'READY') {
            await writeFile(
              path.join(event.directory, 'config.json'),
              '{broken',
            );
            throw new Error('TEST_ONLY: simulated report input corruption');
          }
        },
      },
    );
    expect(result.state).toBe('FAILED');
    expect(result.reason).toContain('Report failure');
    const manifest = await readJson(
      path.join(result.directory, 'manifest.json'),
    );
    expect(manifest.counts).toEqual({
      planned: 200,
      valid: 0,
      invalid: 0,
      notRun: 200,
    });
    const csv = await readFile(
      path.join(result.directory, 'summary.csv'),
      'utf8',
    );
    expect(csv.trim().split('\n')).toHaveLength(201);
    expect(csv).not.toContain('UNVERIFIED');
  });
  it('should require a matching review of the automation in addition to the measured code and protocol', async () => {
    const cfg = (await load()).phases[0].config;
    const metadata = {
      sha: 'test-sha',
      baselineTagSha: 'test-sha',
      dirty: false,
      executorHash: 'exec',
      automationHash: 'automation',
      protocolHash: 'protocol',
    };
    const { configHash } = await import('../../scripts/performance/runner.mjs');
    const approval = {
      approved: true,
      reviewedBy: 'TEST_FIXTURE_ONLY',
      reviewedAt: 'TEST_ONLY',
      pilotRunId: cfg.pilotRunId,
      baselineTag: 'evaluation-baseline-v1',
      baselineSha: metadata.sha,
      configHash: configHash(cfg),
      executorHash: 'exec',
      automationHash: 'automation',
      protocolHash: 'protocol',
    };
    await expect(
      checkApproval(cfg, approval, metadata),
    ).resolves.toBeUndefined();
    await expect(
      checkApproval(cfg, { ...approval, automationHash: 'changed' }, metadata),
    ).rejects.toThrow('automationHash');
    await expect(
      checkApproval(cfg, { ...approval, pilotRunId: 'e3p-other' }, metadata),
    ).rejects.toThrow('Human review');
  });
});

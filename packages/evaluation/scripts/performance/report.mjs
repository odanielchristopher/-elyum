import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { inventory, json, readJson, sha256 } from './io.mjs';
import {
  containmentMetrics,
  mean,
  median,
  parseOha,
  parsePidstat,
  validateMetrics,
} from './metrics.mjs';
import { SCENARIOS, validateResponses } from './scenarios.mjs';

export async function executionMetrics(directory, execution, config) {
  const load = parseOha(
    await readFile(path.join(directory, 'measurement-oha.stdout'), 'utf8'),
    SCENARIOS[execution.scenario].status,
  );
  const resources = parsePidstat(
    await readFile(path.join(directory, 'measurement-pidstat.stdout'), 'utf8'),
    {
      serverPid: execution.serverPid,
      generatorPid: execution.generatorPid,
      seconds: config.measureSeconds,
      loadSeconds: load.seconds,
      timing: execution.timing,
      ...(execution.timing?.schemaVersion === 2
        ? {
            trace: await readJson(
              path.join(directory, 'measurement-pidstat-trace.json'),
            ),
          }
        : {}),
    },
  );
  const contention = containmentMetrics(
    await readJson(path.join(directory, 'contention-before.json')),
    await readJson(path.join(directory, 'contention-after.json')),
  );
  return { ...load, ...resources, ...contention };
}

export async function generateReport(directory) {
  let previous;
  try {
    previous = await readJson(path.join(directory, 'manifest.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const file of previous?.files ?? []) {
    if (
      file.path.startsWith('executions/') ||
      ['config.json', 'plan.json', 'metadata.json'].includes(file.path)
    ) {
      if (
        sha256(await readFile(path.join(directory, file.path))) !== file.sha256
      )
        throw new Error(`Raw-data integrity failed: ${file.path}`);
    }
  }
  const [run, config, plan] = await Promise.all(
    ['run.json', 'config.json', 'plan.json'].map((file) =>
      readJson(path.join(directory, file)),
    ),
  );
  const rows = [];
  for (const item of plan) {
    const executionDirectory = path.join(directory, 'executions', item.id);
    let execution;
    try {
      execution = await readJson(
        path.join(executionDirectory, 'execution.json'),
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const row = {
      ...item,
      state: execution?.state ?? 'NOT_RUN',
      reason: execution?.reason ?? '',
      metrics: null,
    };
    if (execution?.timing) {
      try {
        row.metrics = await executionMetrics(
          executionDirectory,
          execution,
          config,
        );
        row.metrics = validateMetrics(row.metrics, config, execution.timing);
        if (!execution.beforeVerified || !execution.afterVerified)
          throw new Error(
            'Control responses were not verified before and after load',
          );
        validateResponses(
          await readJson(
            path.join(executionDirectory, 'responses-before.json'),
          ),
        );
        validateResponses(
          await readJson(path.join(executionDirectory, 'responses-after.json')),
        );
      } catch (error) {
        if (execution.state === 'VALID')
          throw new Error(
            `Raw-data validation failed for ${item.id}: ${error.message}`,
          );
        row.reason ||= error.message;
      }
    }
    rows.push(row);
  }
  const valid = rows.filter((row) => row.state === 'VALID');
  if (run.state === 'SUCCEEDED' && valid.length !== plan.length)
    throw new Error('Successful state contradicts the raw execution inventory');
  const effects = [];
  const measures = [
    'throughput',
    'meanLatencyMs',
    'p50Ms',
    'p95Ms',
    'p99Ms',
    'serverCpuPercent',
    'serverRssMedianKiB',
    'serverRssMaxKiB',
  ];
  for (const pairId of new Set(plan.map((item) => item.pairId))) {
    const pair = rows.filter((row) => row.pairId === pairId);
    const elyum = pair.find((row) => ['EF', 'EE'].includes(row.treatment));
    const native = pair.find((row) => ['FN', 'EN'].includes(row.treatment));
    if (pair.length !== 2 || pair.some((row) => row.state !== 'VALID')) {
      effects.push({ pairId, state: 'INCOMPLETE' });
      continue;
    }
    effects.push({
      pairId,
      state: 'COMPLETE',
      scenario: elyum.scenario,
      concurrency: elyum.concurrency,
      comparison: `${elyum.treatment}/${native.treatment}`,
      metrics: Object.fromEntries(
        measures.map((metric) => [
          metric,
          {
            absolute: elyum.metrics[metric] - native.metrics[metric],
            relative:
              native.metrics[metric] === 0
                ? null
                : elyum.metrics[metric] / native.metrics[metric] - 1,
            reason: native.metrics[metric] === 0 ? 'ZERO_DENOMINATOR' : null,
          },
        ]),
      ),
    });
  }
  const fields = [
    'id',
    'blockId',
    'pairId',
    'treatment',
    'scenario',
    'concurrency',
    'repetition',
    'state',
    'reason',
    'expectedResponses',
    'unexpectedStatuses',
    'transportErrors',
    'unexpectedStatusRate',
    'transportErrorRate',
    ...measures,
    'generatorCpuPercent',
    'generatorCpuMaxPercent',
    'generatorCapacityPercent',
    'generatorCapacityMaxPercent',
    'sampleCount',
    'stealPercent',
    'cpuPressurePercent',
  ];
  const cell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv =
    [
      fields.map(cell).join(','),
      ...rows.map((row) =>
        fields
          .map((field) => cell(row[field] ?? row.metrics?.[field]))
          .join(','),
      ),
    ].join('\n') + '\n';
  await writeFile(path.join(directory, 'summary.csv'), csv);
  const lines = [
    `# E3 ${run.mode} — ${run.id}`,
    '',
    `State: ${run.state}. Valid: ${valid.length}/${plan.length}.`,
    '',
    `Reason: ${run.reason || 'none'}.`,
    '',
    'All planned executions are retained, including invalid and missing rows. Pilot data are excluded from official results.',
    '',
    'Body and normative headers: control requests before and after load only. During load oha observes status and transport-error distributions, not individual response bodies/headers.',
    '',
    'CPU is process CPU percent (100% = one logical CPU). RSS is KiB. Latencies are ms. Frequency is contextual, never a mandatory invalidation criterion.',
    '',
    '| Execution | State | RPS | p95 ms | Reason |',
    '| --- | --- | ---: | ---: | --- |',
  ];
  for (const row of rows)
    lines.push(
      `| ${row.id} | ${row.state} | ${row.metrics?.throughput?.toFixed(2) ?? ''} | ${row.metrics?.p95Ms?.toFixed(3) ?? ''} | ${row.reason.replaceAll('|', '\\|').replaceAll('\n', ' ')} |`,
    );
  lines.push(
    '',
    '## Paired descriptive effects',
    '',
    'Absolute = Elyum minus native. Relative = Elyum/native − 1. Zero denominators remain undefined. No bootstrap, confidence intervals or hypothesis tests.',
    '',
  );
  const groups = new Map();
  for (const effect of effects.filter(
    (effect) => effect.state === 'COMPLETE',
  )) {
    const key = `${effect.scenario}/c${effect.concurrency}/${effect.comparison}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(effect);
    lines.push(`- ${effect.pairId}: ${JSON.stringify(effect.metrics)}`);
  }
  for (const [key, group] of groups) {
    lines.push('', `### ${key}`, '');
    for (const metric of measures) {
      const values = group
        .map((effect) => effect.metrics[metric].relative)
        .filter((value) => value !== null);
      lines.push(
        `- ${metric}: pairs=${group.length}; defined=${values.length}; relative mean=${values.length ? mean(values) : 'undefined'}; relative median=${values.length ? median(values) : 'undefined'}`,
      );
    }
  }
  lines.push(
    '',
    `Incomplete pairs: ${effects.filter((effect) => effect.state === 'INCOMPLETE').length}.`,
    '',
    'Machine, versions, SHA/tag and tool/build hashes: metadata.json. Raw artifacts: executions/. Rebuild with the report command.',
    '',
  );
  await writeFile(path.join(directory, 'summary.md'), lines.join('\n'));
  const files = (await inventory(directory)).filter(
    (file) => !['manifest.json', 'terminal.json'].includes(file.path),
  );
  const manifest = {
    schemaVersion: 1,
    run,
    counts: {
      planned: plan.length,
      valid: valid.length,
      invalid: rows.filter((row) => row.state === 'INVALID').length,
      notRun: rows.filter((row) => row.state === 'NOT_RUN').length,
    },
    coverage: {
      bodyAndHeaders: 'CONTROL_REQUESTS_BEFORE_AND_AFTER_ONLY',
      duringLoad: 'OHA_STATUS_AND_TRANSPORT_COUNTERS',
    },
    pairedEffects: effects,
    files,
  };
  await json(path.join(directory, 'manifest.json'), manifest);
  if (run.endedAt) {
    await json(path.join(directory, 'terminal.json'), {
      runId: run.id,
      state: run.state,
      delivery: run.delivery,
      manifestSha256: sha256(
        await readFile(path.join(directory, 'manifest.json')),
      ),
      endedAt: run.endedAt,
    });
  }
  return manifest;
}

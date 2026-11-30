import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { runEvaluation } from '../performance/runner.mjs';
import { buildPlan } from '../performance/schedule.mjs';

import {
  invoke,
  uploadCheckpoint,
  uploadFile,
  uploadJson,
} from './storage.mjs';

export function selectAffinity(rows) {
  const cores = new Map();
  for (const row of rows.filter(
    (row) => row.online && row.cpu !== null && row.core !== null,
  )) {
    const key = `${row.socket}:${row.core}`;
    if (!cores.has(key)) cores.set(key, []);
    cores.get(key).push(row.cpu);
  }
  const groups = [...cores.values()].map((cpus) => cpus.sort((a, b) => a - b));
  if (groups.length < 2 || groups[1].length < 2)
    throw new Error(
      'INCONCLUSIVE_TOPOLOGY: need two guest cores and a generator sibling for the planned sensitivity check',
    );
  return {
    server: String(groups[0][0]),
    generator: String(groups[1][0]),
    expandedGenerator: groups[1].join(','),
    guestCores: groups,
    caveat:
      'Guest topology and SMT labels do not prove physical host isolation.',
  };
}
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' && !quoted) {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r' || quoted) cell += char;
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
export async function runCampaign(spec, directory, dependencies = {}) {
  const api = {
    invoke,
    uploadCheckpoint,
    uploadFile,
    uploadJson,
    runEvaluation,
    ...dependencies,
  };
  await mkdir(directory, { recursive: true });
  const mode = spec.mode ?? 'pilot';
  const official = mode === 'collect';
  const base = { bucket: spec.bucket, prefix: spec.prefix };
  const results = [];
  const startedAt = new Date().toISOString();
  let state = 'INCOMPLETE';
  let reason = null;
  try {
    const topology = JSON.parse(
      await api.invoke('lscpu', ['-J', '-e=CPU,CORE,SOCKET,ONLINE']),
    );
    const affinity = selectAffinity(topology.cpus);
    await writeFile(
      path.join(directory, 'topology.json'),
      JSON.stringify({ topology, affinity }, null, 2),
    );
    await api.uploadFile({
      ...base,
      key: `${spec.prefix}/topology.json`,
      file: path.join(directory, 'topology.json'),
    });
    // Check that the role cannot write outside this campaign prefix.
    const denied = path.join(directory, 'denied-test.txt');
    await writeFile(denied, 'deny-test');
    let deniedAsExpected = false;
    try {
      await api.invoke('aws', [
        's3api',
        'put-object',
        '--bucket',
        spec.bucket,
        '--key',
        'outside-prefix-denial-test',
        '--body',
        denied,
      ]);
    } catch (error) {
      if (!error.message.includes('AccessDenied')) throw error;
      deniedAsExpected = true;
    }
    if (!deniedAsExpected)
      throw new Error(
        'Instance IAM policy allowed writes outside the campaign prefix',
      );
    await writeFile(
      path.join(directory, 'iam-negative-test.json'),
      JSON.stringify({ deniedAsExpected }),
    );
    for (const phase of spec.phases) {
      const config = official
        ? phase.config
        : {
            ...phase.config,
            environment: spec.environment,
            affinity: {
              server: affinity.server,
              generator:
                phase.name === 'generator-sensitivity'
                  ? affinity.expandedGenerator
                  : affinity.generator,
            },
          };
      if (
        official &&
        (config.affinity?.server !== affinity.server ||
          config.affinity?.generator !== affinity.generator ||
          JSON.stringify(spec.expectedGuestCores) !==
            JSON.stringify(affinity.guestCores))
      )
        throw new Error(
          'INCONCLUSIVE_TOPOLOGY: reviewed CPU affinity differs from guest topology',
        );
      const result = await api.runEvaluation(config, {
        mode,
        approval: spec.approval ?? null,
        environment: spec.environment,
        outputRoot: path.join(directory, phase.name),
        onCheckpoint: async (event) => {
          process.stdout.write(
            JSON.stringify({
              at: new Date().toISOString(),
              event: 'checkpoint',
              phase: phase.name,
              stage: event.phase,
            }) + '\n',
          );
          await api.uploadCheckpoint({
            bucket: spec.bucket,
            prefix: `${spec.prefix}/phases/${phase.name}`,
            ...event,
          });
        },
      });
      results.push({ phase: phase.name, ...result });
      if (result.state !== 'SUCCEEDED') {
        state = result.state;
        reason = result.reason;
        break;
      }
    }
    if (
      results.length === spec.phases.length &&
      results.every((result) => result.state === 'SUCCEEDED')
    )
      state = 'SUCCEEDED';
  } catch (error) {
    state = error.message.startsWith('INCONCLUSIVE') ? 'INCOMPLETE' : 'FAILED';
    reason = error.message;
  }
  const endedAt = new Date().toISOString();
  const lines = [
    `# Elyum AWS ${mode} ${spec.id}`,
    '',
    `State: ${state}`,
    `Reason: ${reason ?? 'none'}`,
    `Started: ${startedAt}; ended: ${endedAt}`,
    `Code SHA: ${spec.codeSha}`,
    '',
    official
      ? 'Official collection; descriptive paired analysis under the separately reviewed protocol.'
      : 'Exploratory pilot only. No final concurrency selection or TCC conclusion.',
    'Control bodies/headers verified before and after load; during load oha observes status and transport errors only.',
    '',
    '| Phase | Scenario | Treatment | Concurrency | State | RPS | Expected | Unexpected status | Transport | CPU % | RSS median/max KiB | Generator mean/peak % | Steal % | PSI % |',
    '| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |',
  ];
  const csvs = [];
  let completed = 0;
  for (const result of results) {
    const csv = await readFile(
      path.join(result.directory, 'summary.csv'),
      'utf8',
    );
    csvs.push(csv);
    const manifest = JSON.parse(
      await readFile(path.join(result.directory, 'manifest.json'), 'utf8'),
    );
    completed += manifest.counts.valid;
    const rows = parseCsv(csv);
    const headers = rows.shift();
    for (const values of rows) {
      const row = Object.fromEntries(
        headers.map((header, i) => [header, values[i]]),
      );
      lines.push(
        `| ${result.phase} | ${row.scenario} | ${row.treatment} | ${row.concurrency} | ${row.state} | ${row.throughput} | ${row.expectedResponses} | ${row.unexpectedStatuses} | ${row.transportErrors} | ${row.serverCpuPercent} | ${row.serverRssMedianKiB}/${row.serverRssMaxKiB} | ${row.generatorCpuPercent}/${row.generatorCpuMaxPercent} | ${row.stealPercent} | ${row.cpuPressurePercent} |`,
      );
    }
  }
  const table = [];
  for (const phase of spec.phases) {
    const result = results.find((item) => item.phase === phase.name);
    if (result) {
      const csv = parseCsv(
        await readFile(path.join(result.directory, 'summary.csv'), 'utf8'),
      );
      const headers = csv.shift();
      for (const values of csv)
        table.push({
          phase: phase.name,
          ...Object.fromEntries(
            headers.map((header, i) => [header, values[i]]),
          ),
        });
    } else {
      for (const item of buildPlan(phase.config))
        table.push({
          phase: phase.name,
          ...item,
          state: 'NOT_RUN',
          reason: 'Phase not started after earlier failure',
        });
    }
  }
  const columns = [...new Set(table.flatMap((row) => Object.keys(row)))];
  const quote = (value) =>
    '"' + String(value ?? '').replaceAll('"', '""') + '"';
  await writeFile(
    path.join(directory, 'summary.csv'),
    [columns, ...table.map((row) => columns.map((key) => row[key]))]
      .map((row) => row.map(quote).join(','))
      .join('\n') + '\n',
  );
  if (
    state === 'SUCCEEDED' &&
    (completed !== spec.plannedExecutions ||
      table.some((row) => row.state !== 'VALID'))
  )
    throw new Error('Successful campaign contradicts its full raw inventory');
  const summary = {
    schemaVersion: 1,
    id: spec.id,
    state,
    reason,
    startedAt,
    endedAt,
    codeSha: spec.codeSha,
    planned: spec.plannedExecutions,
    completedValid: completed,
    counts: {
      planned: spec.plannedExecutions,
      valid: table.filter((row) => row.state === 'VALID').length,
      invalid: table.filter((row) => row.state === 'INVALID').length,
      notRun: table.filter((row) => row.state === 'NOT_RUN').length,
    },
    results,
    environment: spec.environment,
    delivery: 'PENDING',
    artifactRole: 'PRE_PUBLICATION_SNAPSHOT',
    authoritativeArtifact: 'terminal.json',
  };
  lines.push(
    '',
    `Planned execution states: ${JSON.stringify(summary.counts)}.`,
    '',
    'All phase CSVs and raw archives are preserved under phases/. No replacement of failed attempts. Frequencies are contextual; CPU steal and PSI are observations under the pilot criteria, applied symmetrically.',
    '',
  );
  await writeFile(path.join(directory, 'summary.md'), lines.join('\n'));
  await writeFile(
    path.join(directory, 'campaign.json'),
    JSON.stringify(summary, null, 2),
  );
  for (const [index, csv] of csvs.entries())
    await writeFile(path.join(directory, `phase-${index + 1}.csv`), csv);
  const artifacts = [];
  for (const name of [
    'summary.md',
    'campaign.json',
    'summary.csv',
    'topology.json',
    'iam-negative-test.json',
    ...csvs.map((_, i) => `phase-${i + 1}.csv`),
  ]) {
    try {
      artifacts.push(
        await api.uploadFile({
          bucket: spec.bucket,
          key: `${spec.prefix}/${name}`,
          file: path.join(directory, name),
        }),
      );
    } catch (error) {
      if (
        error.code === 'ENOENT' &&
        ['topology.json', 'iam-negative-test.json'].includes(name)
      )
        continue;
      throw error;
    }
  }
  const manifestReceipt = await api.uploadJson(
    { bucket: spec.bucket, key: `${spec.prefix}/manifest.json` },
    { id: spec.id, files: artifacts },
  );
  const terminal = {
    ...summary,
    artifactRole: 'FINAL_CAMPAIGN_PUBLICATION',
    authoritativeArtifact: 'terminal.json',
    delivery: 'S3_VERIFIED',
    manifestSha256: manifestReceipt.sha256,
    publishedAt: new Date().toISOString(),
  };
  await api.uploadJson(
    {
      bucket: spec.bucket,
      key: `${spec.prefix}/terminal.json`,
      immutable: true,
    },
    terminal,
  );
  return terminal;
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const spec = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const result = await runCampaign(spec, process.argv[3]);
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exitCode = result.state === 'SUCCEEDED' ? 0 : 1;
}

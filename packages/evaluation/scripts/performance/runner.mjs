import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkpointFiles,
  command,
  executable,
  inventory,
  json,
  message,
  readJson,
  sha256,
  startProcess,
  stopProcess,
} from './io.mjs';
import { parseOha, validateMetrics } from './metrics.mjs';
import { executionMetrics, generateReport } from './report.mjs';
import { sampleTrace } from './sample-trace.mjs';
import { SCENARIOS, verifyResponses } from './scenarios.mjs';
import { buildPlan, validateConfig } from './schedule.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(scripts, '../../../..');
const git = async (...args) =>
  (await command('git', ['-C', workspace, ...args])).stdout.trim();
export const configHash = (config) => sha256(JSON.stringify(config));
export async function executorHash() {
  return sha256(JSON.stringify(await inventory(scripts)));
}
export async function automationHash() {
  const files = (await inventory(path.join(scripts, '../aws-pilot'))).filter(
    (file) => !file.path.includes('__pycache__/'),
  );
  return sha256(JSON.stringify(files));
}
export async function checkApproval(config, approval, metadata) {
  if (
    !approval ||
    approval.approved !== true ||
    !approval.reviewedBy ||
    !approval.reviewedAt ||
    !approval.automationHash ||
    !(
      approval.pilotRunId?.startsWith('pilot-') ||
      approval.pilotRunId?.startsWith('e3p-')
    ) ||
    (config.pilotRunId && approval.pilotRunId !== config.pilotRunId)
  )
    throw new Error(
      'Human review of protocol and pilot is required before collection',
    );
  for (const [name, expected] of Object.entries({
    configHash: configHash(config),
    baselineSha: metadata.sha,
    executorHash: metadata.executorHash,
    automationHash: metadata.automationHash,
    protocolHash: metadata.protocolHash,
  })) {
    if (approval[name] !== expected)
      throw new Error(`Approval mismatch: ${name}`);
  }
  if (
    approval.baselineTag !== (config.baselineTag ?? 'evaluation-baseline-v1') ||
    metadata.baselineTagSha !== metadata.sha ||
    metadata.dirty
  )
    throw new Error('A clean, tagged and recorded baseline is required');
}
async function contentionSnapshot() {
  const [stat, pressure] = await Promise.all([
    readFile('/proc/stat', 'utf8'),
    readFile('/proc/pressure/cpu', 'utf8'),
  ]);
  return { epochMs: Date.now(), stat, pressure };
}
async function metadataFor(config, environment) {
  const oha = await executable(config.tools.oha);
  const pidstat = await executable(config.tools.pidstat);
  const versions = {
    node: process.version.slice(1),
    oha: (await command(oha, ['--version'])).stdout.trim(),
    pidstat: (await command(pidstat, ['-V'])).stdout.split('\n')[0].trim(),
    utilLinux: (await command('lscpu', ['--version'])).stdout.trim(),
  };
  for (const [tool, version] of Object.entries(config.versions)) {
    if (versions[tool] !== version)
      throw new Error(
        `Tool version mismatch: ${tool} expected ${version}, observed ${versions[tool]}`,
      );
  }
  const sha = await git('rev-parse', 'HEAD');
  const dirty = Boolean(await git('status', '--porcelain'));
  let baselineTagSha = null;
  try {
    baselineTagSha = await git(
      'rev-parse',
      `refs/tags/${config.baselineTag ?? 'evaluation-baseline-v1'}^{commit}`,
    );
  } catch {
    /* The pilot does not require a baseline tag. */
  }
  const optional = async (file) => {
    try {
      return await readFile(file, 'utf8');
    } catch (error) {
      return { unavailable: error.message };
    }
  };
  return {
    sha,
    dirty,
    baselineTagSha,
    versions,
    oha,
    pidstat,
    executorHash: await executorHash(),
    automationHash: await automationHash(),
    protocolHash: sha256(
      await readFile(
        path.join(
          workspace,
          'docs/evaluation/evaluation-protocol-v0.3-draft.md',
        ),
      ),
    ),
    os: {
      platform: process.platform,
      release: os.release(),
      arch: os.arch(),
      cpus: os.cpus(),
      totalMemory: os.totalmem(),
    },
    topology: (await command('lscpu', ['-e'])).stdout,
    processStatus: await optional('/proc/self/status'),
    osRelease: await optional('/etc/os-release'),
    cpuInfo: await optional('/proc/cpuinfo'),
    environment: environment ??
      config.environment ?? {
        kind: 'LOCAL',
        ami: null,
        instanceType: null,
        availabilityZone: null,
      },
    toolHashes: {
      node: sha256(await readFile(process.execPath)),
      oha: sha256(await readFile(oha)),
      pidstat: sha256(await readFile(pidstat)),
    },
    buildHashes: await inventory(
      path.join(workspace, 'packages/evaluation/dist'),
    ),
    lockfileHash: sha256(
      await readFile(path.join(workspace, 'pnpm-lock.yaml')),
    ),
  };
}
function loadArgs(config, item, seconds, baseUrl) {
  const scenario = SCENARIOS[item.scenario];
  return [
    '--no-tui',
    '--output-format',
    'json',
    '--http-version',
    '1.1',
    '--worker-threads',
    '1',
    '-r',
    '0',
    '-w',
    '-t',
    `${config.timeoutSeconds}s`,
    '-z',
    `${seconds}s`,
    '-c',
    String(item.concurrency),
    '-m',
    scenario.method,
    ...(scenario.input
      ? ['-T', 'application/json', '-d', JSON.stringify(scenario.input)]
      : []),
    `${baseUrl}${scenario.route}`,
  ];
}
export async function runEvaluation(
  config,
  {
    mode = 'pilot',
    outputRoot,
    approval = null,
    signal,
    onCheckpoint,
    environment,
  } = {},
) {
  validateConfig(config, mode);
  if (process.platform !== 'linux')
    throw new Error('The pidstat executor requires Linux');
  const id = `${mode === 'collect' ? 'final' : 'pilot'}-${new Date().toISOString().replaceAll(/[^0-9TZ]/g, '')}-${randomUUID().slice(0, 8)}`;
  const directory = path.join(
    path.resolve(
      outputRoot ?? path.join(workspace, 'packages/evaluation/results'),
    ),
    mode === 'collect' ? 'final' : 'pilot',
    id,
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const plan = buildPlan(config);
  const notify = async (phase, checkpoint = null) => {
    if (!onCheckpoint) return;
    const hookController = new AbortController();
    let timeout;
    try {
      await Promise.race([
        onCheckpoint({
          phase,
          directory,
          checkpoint,
          signal: hookController.signal,
        }),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => {
              hookController.abort();
              reject(new Error('Checkpoint hook timeout'));
            },
            (config.checkpointTimeoutSeconds ?? 120) * 1000,
          );
        }),
      ]);
    } catch (error) {
      throw new Error(`Checkpoint hook failed (${phase}): ${error.message}`);
    } finally {
      clearTimeout(timeout);
    }
  };
  const run = {
    id,
    mode,
    state: 'INCOMPLETE',
    reason: 'Not completed',
    startedAt: new Date().toISOString(),
    delivery: 'LOCAL_ONLY',
  };
  await Promise.all([
    json(path.join(directory, 'run.json'), run),
    json(path.join(directory, 'config.json'), config),
    json(path.join(directory, 'plan.json'), plan),
  ]);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error('Maximum run duration exceeded')),
    config.maxDurationSeconds * 1000,
  );
  const interrupt = () => controller.abort(new Error('Run interrupted'));
  signal?.addEventListener('abort', interrupt, { once: true });
  if (signal?.aborted) interrupt();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  const check = () => {
    if (controller.signal.aborted) throw controller.signal.reason;
  };
  const wait = async (process, timeoutSeconds) => {
    check();
    let timeout;
    let aborted;
    try {
      const result = await Promise.race([
        process.done,
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Tool process timeout')),
            timeoutSeconds * 1000,
          );
          aborted = () => reject(controller.signal.reason);
          controller.signal.addEventListener('abort', aborted, { once: true });
        }),
      ]);
      if (result.code !== 0)
        throw new Error(`Process failed: ${JSON.stringify(result)}`);
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener('abort', aborted);
    }
  };
  try {
    check();
    const metadata = await metadataFor(config, environment);
    await json(path.join(directory, 'metadata.json'), metadata);
    if (mode === 'collect') await checkApproval(config, approval, metadata);
    await generateReport(directory);
    await notify('READY');
    for (const [index, item] of plan.entries()) {
      check();
      const executionDirectory = path.join(directory, 'executions', item.id);
      await mkdir(executionDirectory, { recursive: true });
      const execution = {
        ...item,
        state: 'INVALID',
        startedAt: new Date().toISOString(),
        commands: [],
      };
      let server;
      let warmup;
      let generator;
      let monitor;
      try {
        server = await startProcess(
          process.execPath,
          [path.join(scripts, 'server.mjs'), item.treatment],
          executionDirectory,
          'server',
          true,
        );
        execution.commands.push({
          binary: server.binary,
          args: server.args,
          logger: false,
        });
        const { baseUrl } = await message(server);
        execution.serverPid = server.child.pid;
        const applyAffinity = async (role, pid) => {
          if (!config.affinity?.[role]) return;
          const args = ['-apc', config.affinity[role], String(pid)];
          execution.commands.push({ binary: 'taskset', args });
          await json(
            path.join(executionDirectory, `affinity-${role}.json`),
            await command('taskset', args),
          );
        };
        await applyAffinity('server', server.child.pid);
        await json(
          path.join(executionDirectory, 'responses-before.json'),
          await verifyResponses(baseUrl),
        );
        execution.beforeVerified = true;
        if (config.warmupSeconds) {
          warmup = await startProcess(
            metadata.oha,
            loadArgs(config, item, config.warmupSeconds, baseUrl),
            executionDirectory,
            'warmup-oha',
          );
          execution.commands.push({ binary: warmup.binary, args: warmup.args });
          await wait(warmup, config.warmupSeconds + config.timeoutSeconds + 5);
          const warmupMetrics = parseOha(
            await readFile(
              path.join(executionDirectory, 'warmup-oha.stdout'),
              'utf8',
            ),
            SCENARIOS[item.scenario].status,
          );
          if (warmupMetrics.transportErrors || warmupMetrics.unexpectedStatuses)
            throw new Error('Unexpected responses during warmup');
        }
        generator = await startProcess(
          process.execPath,
          [
            path.join(scripts, 'gate.mjs'),
            metadata.oha,
            ...loadArgs(config, item, config.measureSeconds, baseUrl),
          ],
          executionDirectory,
          'measurement-oha',
          true,
        );
        await message(generator);
        await applyAffinity('generator', generator.child.pid);
        execution.generatorPid = generator.child.pid;
        const trace = sampleTrace([server.child.pid, generator.child.pid]);
        monitor = await startProcess(
          metadata.pidstat,
          [
            '-H',
            '-h',
            '-u',
            '-r',
            '-p',
            `${server.child.pid},${generator.child.pid}`,
            '1',
          ],
          executionDirectory,
          'measurement-pidstat',
          false,
          trace.line,
        );
        let traceTimeout;
        try {
          await Promise.race([
            trace.first,
            monitor.done.then(() => {
              throw new Error('pidstat exited before its baseline sample');
            }),
            new Promise((_, reject) => {
              traceTimeout = setTimeout(
                () => reject(new Error('pidstat baseline timeout')),
                5000,
              );
            }),
          ]);
        } finally {
          clearTimeout(traceTimeout);
        }
        execution.commands.push(
          ...[generator, monitor].map((proc) => ({
            binary: proc.binary,
            args: proc.args,
          })),
        );
        const before = await contentionSnapshot();
        await json(
          path.join(executionDirectory, 'contention-before.json'),
          before,
        );
        execution.timing = {
          schemaVersion: 2,
          startedEpochMs: Date.now(),
          startedMonotonicNs: process.hrtime.bigint().toString(),
        };
        generator.child.once('message', (anchor) => {
          execution.timing.execAnchor = anchor;
        });
        generator.child.send({ start: true });
        await wait(
          generator,
          config.measureSeconds + config.timeoutSeconds + 5,
        );
        execution.timing.endedEpochMs = Date.now();
        execution.timing.endedMonotonicNs = process.hrtime.bigint().toString();
        await stopProcess(monitor);
        await json(
          path.join(executionDirectory, 'measurement-pidstat-trace.json'),
          trace.frames,
        );
        await json(
          path.join(executionDirectory, 'contention-after.json'),
          await contentionSnapshot(),
        );
        if (server.child.exitCode !== null || server.child.signalCode)
          throw new Error('Server exited during measurement');
        await json(
          path.join(executionDirectory, 'responses-after.json'),
          await verifyResponses(baseUrl),
        );
        execution.afterVerified = true;
        const metrics = await executionMetrics(
          executionDirectory,
          execution,
          config,
        );
        validateMetrics(metrics, config, execution.timing);
        execution.state = 'VALID';
      } catch (error) {
        execution.reason = error.message;
        throw error;
      } finally {
        for (const proc of [generator, monitor, warmup, server])
          await stopProcess(proc);
        execution.endedAt = new Date().toISOString();
        await json(path.join(executionDirectory, 'execution.json'), execution);
      }
      if (
        index === plan.length - 1 ||
        plan[index + 1].blockId !== item.blockId
      ) {
        await generateReport(directory);
        const checkpointDirectory = path.join(directory, 'checkpoints');
        await mkdir(checkpointDirectory, { recursive: true });
        await json(path.join(checkpointDirectory, `${item.blockId}.json`), {
          runId: id,
          blockId: item.blockId,
          completed: index + 1,
          at: new Date().toISOString(),
          files: checkpointFiles(await inventory(directory)),
        });
        await notify(
          'BLOCK',
          path.join(checkpointDirectory, `${item.blockId}.json`),
        );
      }
    }
    run.state = 'SUCCEEDED';
    run.reason = null;
  } catch (error) {
    run.state = controller.signal.aborted ? 'INCOMPLETE' : 'FAILED';
    run.reason = error.message;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', interrupt);
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
    run.endedAt = new Date().toISOString();
    await json(path.join(directory, 'run.json'), run);
    let reportComplete = false;
    try {
      await generateReport(directory);
      reportComplete = true;
    } catch (error) {
      run.state = 'FAILED';
      run.reason = `Report failure: ${error.message}`;
      await json(path.join(directory, 'run.json'), run);
      await writeFile(
        path.join(directory, 'report-error.txt'),
        error.stack ?? error.message,
      );
      await writeFile(
        path.join(directory, 'summary.md'),
        `# E3 report failed\n\nRun: ${id}\n\nState: FAILED\n\n${run.reason}\n\nRaw files are retained. Metrics could not be validated; no successful result is asserted.\n`,
      );
      const fallback = [];
      for (const item of plan) {
        let recorded = null;
        try {
          recorded = await readJson(
            path.join(directory, 'executions', item.id, 'execution.json'),
          );
        } catch (readError) {
          if (readError.code !== 'ENOENT') recorded = { state: 'UNREADABLE' };
        }
        fallback.push({
          id: item.id,
          state: recorded ? 'INVALID' : 'NOT_RUN',
          recordedState: recorded?.state ?? 'NOT_RUN',
        });
      }
      const fallbackCounts = {
        planned: plan.length,
        valid: 0,
        invalid: fallback.filter((row) => row.state === 'INVALID').length,
        notRun: fallback.filter((row) => row.state === 'NOT_RUN').length,
      };
      await writeFile(
        path.join(directory, 'summary.csv'),
        'id,state,recordedState,reason\n' +
          fallback
            .map(
              (row) =>
                `"${row.id}","${row.state}","${row.recordedState}","REPORT_FAILURE"`,
            )
            .join('\n') +
          '\n',
      );
      await json(path.join(directory, 'manifest.json'), {
        schemaVersion: 1,
        run,
        reportError: error.message,
        counts: fallbackCounts,
        files: (await inventory(directory)).filter(
          (file) => !['manifest.json', 'terminal.json'].includes(file.path),
        ),
      });
      await json(path.join(directory, 'terminal.json'), {
        runId: id,
        state: 'FAILED',
        delivery: 'LOCAL_ONLY',
        manifestSha256: sha256(
          await readFile(path.join(directory, 'manifest.json')),
        ),
      });
    }
    try {
      await notify('FINAL');
    } catch (error) {
      run.state = 'FAILED';
      run.reason = [run.reason, error.message].filter(Boolean).join('; ');
      run.delivery = 'EXTERNAL_HOOK_FAILED';
      await json(path.join(directory, 'run.json'), run);
      if (reportComplete) await generateReport(directory);
    }
  }
  return { directory, ...run };
}

const finite = (value, name) => {
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`Missing or invalid metric: ${name}`);
  return value;
};
export const mean = (values) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function parseOha(raw, expectedStatus) {
  const data = JSON.parse(raw);
  const counts = (distribution, label) => {
    if (
      !distribution ||
      typeof distribution !== 'object' ||
      Array.isArray(distribution)
    )
      throw new Error(`Missing ${label}`);
    return Object.entries(distribution).map(([key, count]) => {
      if (!Number.isSafeInteger(count) || count < 0)
        throw new Error(`Invalid ${label} count`);
      return [key, count];
    });
  };
  const statuses = counts(
    data.statusCodeDistribution,
    'statusCodeDistribution',
  );
  const errors = counts(data.errorDistribution, 'errorDistribution');
  const expectedResponses = statuses
    .filter(([status]) => status === String(expectedStatus))
    .reduce((n, [, count]) => n + count, 0);
  const unexpectedStatuses = statuses
    .filter(([status]) => status !== String(expectedStatus))
    .reduce((n, [, count]) => n + count, 0);
  const transportErrors = errors.reduce((n, [, count]) => n + count, 0);
  const seconds = finite(data.summary?.total, 'duration');
  if (
    !seconds ||
    expectedResponses + unexpectedStatuses + transportErrors === 0
  )
    throw new Error('No responses or empty measurement');
  const metrics = {
    expectedResponses,
    unexpectedStatuses,
    transportErrors,
    unexpectedStatusRate:
      unexpectedStatuses /
      (expectedResponses + unexpectedStatuses + transportErrors),
    transportErrorRate:
      transportErrors /
      (expectedResponses + unexpectedStatuses + transportErrors),
    throughput: finite(data.summary?.requestsPerSec, 'requestsPerSec'),
    meanLatencyMs: finite(data.summary?.average, 'average') * 1000,
    p50Ms: finite(data.latencyPercentiles?.p50, 'p50') * 1000,
    p95Ms: finite(data.latencyPercentiles?.p95, 'p95') * 1000,
    p99Ms: finite(data.latencyPercentiles?.p99, 'p99') * 1000,
    seconds,
    bodyAndHeadersDuringLoad: 'NOT_OBSERVED_BY_OHA',
  };
  if (
    Math.abs(
      metrics.throughput * seconds -
        (expectedResponses + unexpectedStatuses + transportErrors),
    ) > Math.max(2, expectedResponses * 0.001)
  )
    throw new Error('Inconsistent oha request counters');
  return metrics;
}

export function parsePidstat(
  raw,
  { serverPid, generatorPid, seconds, trace, timing, loadSeconds = seconds },
) {
  let columns;
  const samples = [];
  const reports = [];
  let report;
  for (const line of raw.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === '#' && parts.includes('%CPU') && parts.includes('RSS')) {
      columns = parts.slice(1);
    } else if (/^\d+(\.\d+)?$/.test(parts[0]) && columns) {
      const row = Object.fromEntries(
        columns.map((column, i) => [column, parts[i]]),
      );
      const sample = {
        timestamp: Number(parts[0]),
        pid: Number(row.PID),
        cpu: finite(Number(row['%CPU']), '%CPU'),
        rssKiB: finite(Number(row.RSS), 'RSS'),
      };
      samples.push(sample);
      if (
        !report ||
        report.timestamp !== sample.timestamp ||
        report.samples.some((previous) => previous.pid === sample.pid)
      ) {
        report = { timestamp: sample.timestamp, samples: [] };
        reports.push(report);
      }
      report.samples.push(sample);
    }
  }
  let selected = samples;
  let coverage;
  if (timing?.schemaVersion === 2) {
    if (
      !timing.execAnchor?.executing ||
      !trace ||
      trace.length !== reports.length
    )
      throw new Error('Missing pidstat monotonic coverage trace');
    const start = BigInt(timing.execAnchor.monotonicNs);
    const offset = (frame) =>
      Number(BigInt(frame.receivedMonotonicNs) - start) / 1e9;
    const close = Number(BigInt(timing.endedMonotonicNs) - start) / 1e9;
    if (close < loadSeconds || close - loadSeconds > 7)
      throw new Error('Invalid oha load/close timing');
    for (const [index, frame] of trace.entries()) {
      const actual = reports[index];
      if (
        actual.timestamp !== frame.timestamp ||
        JSON.stringify(actual.samples.map((s) => s.pid)) !==
          JSON.stringify(frame.pids)
      )
        throw new Error('Pidstat trace does not match raw reports');
      if (
        index &&
        (offset(frame) <= offset(trace[index - 1]) ||
          offset(frame) - offset(trace[index - 1]) > 1.5)
      )
        throw new Error('Lost pidstat samples: monotonic gap or duplicate');
    }
    // Baseline precedes load. Use only interval endpoints inside the oha window;
    // serialization/printing/exit time is preserved separately, never added to it.
    const indexes = trace.flatMap((frame, index) =>
      offset(frame) > 0 && offset(frame) <= loadSeconds ? [index] : [],
    );
    if (!indexes.length || !trace.some((frame) => offset(frame) <= 0))
      throw new Error('Lost pidstat samples: missing baseline or load samples');
    selected = indexes.flatMap((index) => reports[index].samples);
    coverage = {
      clock: 'MONOTONIC_RECEIPT',
      firstOffsetSeconds: offset(trace[indexes[0]]),
      lastOffsetSeconds: offset(trace[indexes.at(-1)]),
      loadSeconds,
      processCloseSeconds: close,
      postLoadSeconds: close - loadSeconds,
    };
    if (
      coverage.firstOffsetSeconds > 1.5 ||
      loadSeconds - coverage.lastOffsetSeconds > 1.5
    )
      throw new Error('Lost pidstat samples: load boundaries not covered');
  }
  const groups = [serverPid, generatorPid].map((pid) =>
    selected.filter((sample) => sample.pid === pid),
  );
  for (const group of groups) {
    if (group.length < Math.max(2, Math.floor(seconds) - (coverage ? 1 : 0)))
      throw new Error('Lost pidstat samples: insufficient coverage');
    for (let i = 1; i < group.length; i++) {
      if (!coverage && group[i].timestamp - group[i - 1].timestamp !== 1)
        throw new Error('Lost pidstat samples: timestamp gap or duplicate');
    }
  }
  if (Math.abs(groups[0].length - groups[1].length) > 0)
    throw new Error('Lost pidstat samples: PID coverage differs');
  return {
    serverCpuPercent: mean(groups[0].map((sample) => sample.cpu)),
    serverRssMedianKiB: median(groups[0].map((sample) => sample.rssKiB)),
    serverRssMaxKiB: Math.max(...groups[0].map((sample) => sample.rssKiB)),
    generatorCpuPercent: mean(groups[1].map((sample) => sample.cpu)),
    generatorCpuMaxPercent: Math.max(...groups[1].map((sample) => sample.cpu)),
    sampleCount: groups[0].length,
    firstSampleEpoch: groups[0][0].timestamp,
    lastSampleEpoch: groups[0].at(-1).timestamp,
    ...(coverage ? { coverage } : {}),
  };
}

export function containmentMetrics(before, after) {
  const parse = (snapshot) => {
    const ticks = snapshot.stat
      .split('\n')[0]
      .trim()
      .split(/\s+/)
      .slice(1)
      .map(Number);
    const pressure = /some .*total=(\d+)/.exec(snapshot.pressure);
    if (
      ticks.length < 8 ||
      ticks.some((tick) => !Number.isFinite(tick) || tick < 0) ||
      !pressure
    )
      throw new Error('Missing VM contention telemetry');
    return {
      total: ticks.slice(0, 8).reduce((a, b) => a + b, 0),
      steal: ticks[7],
      pressure: Number(pressure[1]),
    };
  };
  const a = parse(before);
  const b = parse(after);
  const elapsed = after.epochMs - before.epochMs;
  if (elapsed <= 0 || b.total <= a.total)
    throw new Error('Invalid contention interval');
  if (b.steal < a.steal || b.pressure < a.pressure)
    throw new Error('Contention counters reset');
  return {
    stealPercent: ((b.steal - a.steal) / (b.total - a.total)) * 100,
    cpuPressurePercent: ((b.pressure - a.pressure) / (elapsed * 1000)) * 100,
  };
}

export function validateMetrics(metrics, config, timing) {
  if (metrics.transportErrors || metrics.unexpectedStatuses)
    throw new Error(
      `Unexpected load responses: transport=${metrics.transportErrors}, status=${metrics.unexpectedStatuses}`,
    );
  const normalized = metrics.generatorCpuPercent / config.generatorCpuCapacity;
  const peak =
    (metrics.generatorCpuMaxPercent ?? metrics.generatorCpuPercent) /
    config.generatorCpuCapacity;
  if (Math.max(normalized, peak) >= config.maxGeneratorCpuPercent)
    throw new Error(
      `Generator saturation: ${normalized.toFixed(2)}% of declared capacity`,
    );
  if (
    !metrics.coverage &&
    (metrics.firstSampleEpoch < timing.startedEpochMs / 1000 - 1 ||
      metrics.firstSampleEpoch > timing.startedEpochMs / 1000 + 1.5 ||
      metrics.lastSampleEpoch < timing.endedEpochMs / 1000 - 1.5)
  )
    throw new Error('Lost pidstat samples: measurement boundaries not covered');
  if (
    metrics.seconds < config.measureSeconds * 0.98 ||
    metrics.seconds > config.measureSeconds + config.timeoutSeconds + 1
  )
    throw new Error('Unexpected measurement duration');
  for (const [metric, limit] of [
    ['stealPercent', config.containment?.maxStealPercent],
    ['cpuPressurePercent', config.containment?.maxCpuPressurePercent],
  ]) {
    if (limit !== null && limit !== undefined && metrics[metric] > limit)
      throw new Error(`VM contention exceeds pilot criterion: ${metric}`);
  }
  return {
    ...metrics,
    generatorCapacityPercent: normalized,
    generatorCapacityMaxPercent: peak,
  };
}

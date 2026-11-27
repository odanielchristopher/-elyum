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

export function parsePidstat(raw, { serverPid, generatorPid, seconds }) {
  let columns;
  const samples = [];
  for (const line of raw.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === '#' && parts.includes('%CPU') && parts.includes('RSS')) {
      columns = parts.slice(1);
    } else if (/^\d+(\.\d+)?$/.test(parts[0]) && columns) {
      const row = Object.fromEntries(
        columns.map((column, i) => [column, parts[i]]),
      );
      samples.push({
        timestamp: Number(parts[0]),
        pid: Number(row.PID),
        cpu: finite(Number(row['%CPU']), '%CPU'),
        rssKiB: finite(Number(row.RSS), 'RSS'),
      });
    }
  }
  const groups = [serverPid, generatorPid].map((pid) =>
    samples.filter((sample) => sample.pid === pid),
  );
  for (const group of groups) {
    if (group.length < Math.max(2, Math.floor(seconds)))
      throw new Error('Lost pidstat samples: insufficient coverage');
    for (let i = 1; i < group.length; i++) {
      if (group[i].timestamp - group[i - 1].timestamp !== 1)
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
    metrics.firstSampleEpoch < timing.startedEpochMs / 1000 - 1 ||
    metrics.firstSampleEpoch > timing.startedEpochMs / 1000 + 1.5 ||
    metrics.lastSampleEpoch < timing.endedEpochMs / 1000 - 1.5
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

import { SCENARIOS } from './scenarios.mjs';

export function buildPlan(config) {
  let state = config.seed >>> 0;
  const random = () => {
    state += 0x6d2b79f5;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const shuffle = (items) => {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const cells = Object.entries(config.concurrency).flatMap(
    ([scenario, levels]) =>
      levels.map((concurrency, level) => ({ scenario, concurrency, level })),
  );
  const orders = new Map(
    cells.map((cell, cellIndex) => {
      if (config.pilotBalancedOrder && config.repetitions === 1) {
        const latin = [
          { hosts: [0], fastify: [0], express: [0] },
          { hosts: [0], fastify: [1], express: [1] },
          { hosts: [1], fastify: [1], express: [0] },
          { hosts: [1], fastify: [0], express: [1] },
        ];
        return [
          `${cell.scenario}-${cell.level}`,
          latin[(cellIndex + config.seed) % 4],
        ];
      }
      const balance = () =>
        shuffle(Array.from({ length: config.repetitions }, (_, i) => i % 2));
      return [
        `${cell.scenario}-${cell.level}`,
        { hosts: balance(), fastify: balance(), express: balance() },
      ];
    }),
  );
  const plan = [];
  for (let repetition = 0; repetition < config.repetitions; repetition++) {
    for (const cell of shuffle(cells)) {
      const order = orders.get(`${cell.scenario}-${cell.level}`);
      const pairs = [
        order.fastify[repetition] ? ['FN', 'EF'] : ['EF', 'FN'],
        order.express[repetition] ? ['EN', 'EE'] : ['EE', 'EN'],
      ];
      if (order.hosts[repetition]) pairs.reverse();
      const blockId = `r${repetition + 1}-${cell.scenario}-l${cell.level + 1}`;
      for (const pair of pairs) {
        for (const treatment of pair) {
          plan.push({
            ...cell,
            repetition: repetition + 1,
            blockId,
            pairId: `${blockId}-${pair.includes('EF') ? 'fastify' : 'express'}`,
            treatment,
            id: `${String(plan.length + 1).padStart(3, '0')}-${blockId}-${treatment}`,
          });
        }
      }
    }
  }
  return plan;
}

export function validateConfig(config, mode) {
  if (!['pilot', 'collect'].includes(mode))
    throw new Error('Unknown execution mode');
  const positive = (value) => Number.isFinite(value) && value > 0;
  if (
    !Number.isInteger(config.seed) ||
    config.seed < 0 ||
    config.seed > 0xffffffff
  )
    throw new Error('A uint32 seed is required');
  if (!Number.isInteger(config.repetitions) || config.repetitions < 1)
    throw new Error('Invalid repetitions');
  if (
    !Number.isFinite(config.warmupSeconds) ||
    config.warmupSeconds < 0 ||
    !positive(config.measureSeconds) ||
    config.measureSeconds < 3
  )
    throw new Error(
      'Measurement requires at least 3 seconds for pidstat coverage',
    );
  if (!positive(config.timeoutSeconds) || !positive(config.maxDurationSeconds))
    throw new Error('Timeouts are required');
  if (
    !positive(config.generatorCpuCapacity) ||
    !positive(config.maxGeneratorCpuPercent) ||
    config.maxGeneratorCpuPercent > 100
  )
    throw new Error('Generator capacity and saturation threshold are required');
  if (
    config.checkpointTimeoutSeconds !== undefined &&
    !positive(config.checkpointTimeoutSeconds)
  )
    throw new Error('Invalid checkpoint timeout');
  if (!config.concurrency || !Object.keys(config.concurrency).length)
    throw new Error('Concurrency levels are required');
  for (const [scenario, levels] of Object.entries(config.concurrency)) {
    if (
      !SCENARIOS[scenario] ||
      !Array.isArray(levels) ||
      !levels.length ||
      new Set(levels).size !== levels.length ||
      levels.some((v) => !Number.isInteger(v) || v < 1)
    )
      throw new Error(`Invalid concurrency: ${scenario}`);
  }
  for (const value of Object.values(config.containment ?? {})) {
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100))
      throw new Error('Invalid containment threshold');
  }
  if (mode === 'collect') {
    if (
      config.versions?.node !== '24.15.0' ||
      !config.versions?.oha ||
      !config.versions?.pidstat ||
      !config.versions?.utilLinux
    )
      throw new Error('Official tool versions must be pinned');
    if (
      config.repetitions !== 10 ||
      config.warmupSeconds !== 30 ||
      config.measureSeconds !== 60 ||
      Object.keys(config.concurrency).length !== 3 ||
      JSON.stringify(config.concurrency.B1) !== '[1,4]' ||
      JSON.stringify(config.concurrency.B2) !== '[1,4]' ||
      JSON.stringify(config.concurrency.B3) !== '[1]'
    )
      throw new Error(
        'Official collection requires the fixed 200-execution design',
      );
    if (
      !Number.isFinite(config.containment?.maxStealPercent) ||
      (!Number.isFinite(config.containment?.maxCpuPressurePercent) &&
        !(
          config.containment?.maxCpuPressurePercent === null &&
          config.cpuPressureObservationOnly === true
        ))
    )
      throw new Error(
        'Official containment criteria must be defined by the pilot',
      );
  }
}

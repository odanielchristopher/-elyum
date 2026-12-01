import assert from 'node:assert/strict';

import { CUSTOMER, http, IDS, json, ORDER, REASON } from './contracts.mjs';

/** Driver is implemented and counted in each M1 patch, using its real domain API. */
export function assertM1Domain(driver) {
  for (const name of [
    'restoreCancelled',
    'restoreConfirmed',
    'cancel',
    'pending',
    'reason',
    'tryMutateExposedCancellation',
    'transition',
  ])
    assert.equal(
      typeof driver[name],
      'function',
      `Missing domain driver operation: ${name}`,
    );
  const domainError = (error) => error?.code === 'DOMAIN_VALIDATION_ERROR';
  for (const reason of [
    undefined,
    null,
    '',
    ' ',
    'a'.repeat(9),
    'a'.repeat(201),
  ]) {
    assert.throws(() => driver.restoreCancelled(reason), domainError);
    assert.throws(() => driver.cancel(driver.pending(), reason), domainError);
  }
  for (const length of [10, 200]) {
    const reason = 'a'.repeat(length);
    const restored = driver.restoreCancelled(`  ${reason}  `);
    assert.equal(driver.reason(restored), reason);
  }
  assert.equal(driver.reason(driver.pending()), undefined);
  assert.equal(driver.reason(driver.restoreConfirmed(undefined)), undefined);
  for (const forbidden of [{ reason: REASON }, null, ''])
    assert.throws(() => driver.restoreConfirmed(forbidden), domainError);
  const cancelled = driver.cancel(driver.pending(), ` ${REASON} `);
  assert.equal(driver.reason(cancelled), REASON);
  driver.tryMutateExposedCancellation(cancelled, 'A replacement reason');
  assert.equal(driver.reason(cancelled), REASON);
  for (const status of ['cancelled', 'confirmed'])
    assert.throws(
      () => driver.transition(cancelled, status, REASON),
      (error) => error?.code === 'INVALID_ORDER_STATUS_TRANSITION',
    );
}

/** open(probe) must install the probe at a real use case, then start real HTTP. */
export async function assertM3UseCaseOverlap(open) {
  const customers = [CUSTOMER, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'];
  let release;
  const barrier = new Promise((resolve) => {
    release = resolve;
  });
  const observations = [];
  let app;
  const probe = async (input, readCurrentId) => {
    const index = customers.indexOf(input.customerId);
    assert.notEqual(index, -1);
    const before = readCurrentId();
    assert.equal(before, IDS[index]);
    const observation = { customer: input.customerId, before };
    assert.equal(
      observations.some((row) => row.customer === input.customerId),
      false,
    );
    observations.push(observation);
    if (observations.length === 2) release();
    let timer;
    try {
      await Promise.race([
        barrier,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Use cases did not overlap')),
            3000,
          );
        }),
      ]);
      const after = readCurrentId();
      assert.equal(after, IDS[index]);
      observation.after = after;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    app = await open(probe);
    const responses = await Promise.all(
      customers.map((customerId, index) =>
        http(
          app.baseUrl,
          '/orders/preview',
          'POST',
          { ...ORDER, customerId },
          { 'x-request-id': IDS[index] },
        ),
      ),
    );
    responses.forEach((response, index) => {
      json(response, 200);
      assert.equal(response.requestId, IDS[index]);
    });
    assert.equal(observations.length, 2);
    for (const row of observations) assert.equal(row.after, row.before);
  } finally {
    release();
    await app?.close();
  }
  return observations;
}

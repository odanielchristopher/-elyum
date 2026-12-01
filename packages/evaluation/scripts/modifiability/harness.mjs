import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

import { acceptance, http, IDS, json } from './contracts.mjs';

export const treatments = { EF: 'elyum-fastify', FN: 'fastify-native' };
export function loadStart(workspace, treatment) {
  if (!treatments[treatment]) throw new Error('Unsupported E1 treatment');
  const evaluation = path.join(workspace, 'packages/evaluation');
  const load = createRequire(path.join(evaluation, 'package.json'));
  const module = load(
    path.join(evaluation, 'dist', treatments[treatment], 'src/index.js'),
  );
  if (typeof module.startApplication !== 'function')
    throw new Error('Public startup missing');
  return module.startApplication;
}
export async function runAcceptance(start, scenario) {
  if (!acceptance[scenario]) throw new Error('Unknown E1 scenario');
  const results = [];
  for (const test of acceptance[scenario]) {
    let app;
    let stage = 'HARNESS';
    const context = { generated: 0 };
    try {
      app = await start({
        host: '127.0.0.1',
        port: 0,
        logger: false,
        ...(test.dependencies.deterministicRequestIds
          ? {
              requestIdGenerator: { generate: () => IDS[context.generated++] },
              idGenerator: {
                generate: () => '55555555-5555-4555-8555-555555555555',
              },
            }
          : {}),
        ...(test.dependencies.failingClock
          ? {
              clock: {
                now() {
                  throw new Error('Controlled clock failure');
                },
              },
            }
          : {}),
      });
      const ready = await http(app.baseUrl, '/health', 'GET', undefined, {
        'x-request-id': IDS[0],
      });
      assert.deepEqual(json(ready, 200), { status: 'ok', version: '0.1.0' });
      stage = 'REQUIREMENT';
      await test.run(app.baseUrl, context);
      results.push({
        id: test.id,
        state: 'PASS',
        baselineExpected: test.baselineExpected,
      });
    } catch (error) {
      results.push({
        id: test.id,
        state:
          stage === 'REQUIREMENT' && error instanceof assert.AssertionError
            ? 'REQUIREMENT_FAILURE'
            : 'HARNESS_ERROR',
        baselineExpected: test.baselineExpected,
        reason: error.message,
      });
    } finally {
      try {
        await app?.close();
      } catch (error) {
        results.push({
          id: test.id + '-cleanup',
          state: 'HARNESS_ERROR',
          reason: error.message,
        });
      }
    }
  }
  return results;
}

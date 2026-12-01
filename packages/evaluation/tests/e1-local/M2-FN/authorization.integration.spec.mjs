import { createRequire } from 'node:module';

import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  startApplication,
} = require('../../../dist/fastify-native/src/index.js');

it('should authorize before parsing a protected body and retain the source header', async () => {
  const app = await startApplication({
    host: '127.0.0.1',
    port: 0,
    logger: false,
  });
  try {
    for (const [authorization, status, code] of [
      [undefined, 401, 'UNAUTHORIZED'],
      ['Bearer customer-token', 403, 'FORBIDDEN'],
    ]) {
      const response = await fetch(app.baseUrl + '/products', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: '{',
      });
      expect(response.status).toBe(status);
      expect(response.headers.get('x-request-source')).toBe('evaluation');
      expect((await response.json()).code).toBe(code);
    }
  } finally {
    await app.close();
  }
});

it('should retain public access and allow customer reads over real HTTP', async () => {
  const app = await startApplication({
    host: '127.0.0.1',
    port: 0,
    logger: false,
  });
  try {
    const publicResponse = await fetch(app.baseUrl + '/products', {
      headers: { authorization: 'invalid' },
    });
    expect(publicResponse.status).toBe(200);
    expect((await publicResponse.json()).length).toBe(3);
    const orders = await fetch(app.baseUrl + '/orders', {
      headers: { authorization: 'Bearer customer-token' },
    });
    expect(orders.status).toBe(200);
    expect(await orders.json()).toEqual([]);
  } finally {
    await app.close();
  }
});

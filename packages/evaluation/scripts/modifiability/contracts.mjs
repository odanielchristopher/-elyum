import assert from 'node:assert/strict';

export const CUSTOMER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const PRODUCT = '11111111-1111-4111-8111-111111111111';
export const MISSING = '99999999-9999-4999-8999-999999999999';
export const ORDER = {
  customerId: CUSTOMER,
  items: [{ productId: PRODUCT, quantity: 2 }],
};
export const PRODUCT_INPUT = {
  name: 'Desk Lamp',
  description: 'Adjustable desk lamp',
  priceInCents: 15000,
};
export const REASON = 'Customer requested cancellation';
export const IDS = [
  '44444444-4444-4444-8444-444444444441',
  '44444444-4444-4444-8444-444444444442',
];
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function http(baseUrl, route, method = 'GET', body, headers = {}) {
  const response = await fetch(baseUrl + route, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(5000),
  });
  const text = await response.text();
  return {
    status: response.status,
    source: response.headers.get('x-request-source'),
    requestId: response.headers.get('x-request-id'),
    contentType: response.headers.get('content-type'),
    text,
  };
}
export function json(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.source, 'evaluation');
  assert.equal(typeof response.contentType, 'string');
  assert.match(response.contentType, /^application\/json/i);
  let body;
  assert.doesNotThrow(() => {
    body = JSON.parse(response.text);
  });
  return body;
}
function error(response, status, code) {
  const body = json(response, status);
  assert.equal(body.code, code);
  assert.equal(typeof body.message, 'string');
  if (code === 'VALIDATION_ERROR') {
    assert.equal(Array.isArray(body.errors), true);
    assert.ok(body.errors.length > 0);
    for (const item of body.errors)
      for (const field of ['field', 'code', 'message'])
        assert.equal(typeof item[field], 'string');
  }
}
async function order(base) {
  return json(
    await http(base, '/orders', 'POST', ORDER, {
      authorization: 'Bearer admin-token',
    }),
    201,
  );
}
const entry = (id, baselineExpected, run, dependencies = {}) => ({
  id,
  baselineExpected,
  run,
  dependencies,
});

function m1() {
  const cases = [];
  for (const length of [10, 200])
    cases.push(
      entry(`M1-valid-${length}`, 'REQUIREMENT_FAILURE', async (url) => {
        const created = await order(url);
        assert.equal(created.cancellation, undefined);
        const reason = 'a'.repeat(length);
        const updated = json(
          await http(url, `/orders/${created.id}/status`, 'PATCH', {
            status: 'cancelled',
            cancellation: { reason: `  ${reason}  ` },
          }),
          200,
        );
        assert.deepEqual(updated.cancellation, { reason });
        assert.deepEqual(
          json(await http(url, `/orders/${created.id}`), 200),
          updated,
        );
        assert.deepEqual(json(await http(url, '/orders'), 200), [updated]);
      }),
    );
  for (const [name, cancellation] of [
    ['missing', undefined],
    ['null', null],
    ['empty-object', {}],
    ['null-reason', { reason: null }],
    ['empty', { reason: '' }],
    ['blank', { reason: '   ' }],
    ['short', { reason: 'a'.repeat(9) }],
    ['long', { reason: 'a'.repeat(201) }],
    ['numeric', { reason: 123 }],
  ])
    cases.push(
      entry(`M1-invalid-${name}`, 'REQUIREMENT_FAILURE', async (url) => {
        const created = await order(url);
        error(
          await http(url, `/orders/${created.id}/status`, 'PATCH', {
            status: 'cancelled',
            ...(cancellation === undefined ? {} : { cancellation }),
          }),
          400,
          'VALIDATION_ERROR',
        );
        const after = json(await http(url, `/orders/${created.id}`), 200);
        assert.equal(after.status, 'pending');
        assert.equal(after.cancellation, undefined);
      }),
    );
  for (const [name, cancellation] of [
    ['object', { reason: REASON }],
    ['null', null],
    ['empty', ''],
  ])
    cases.push(
      entry(
        `M1-confirm-forbidden-${name}`,
        'REQUIREMENT_FAILURE',
        async (url) => {
          const created = await order(url);
          error(
            await http(url, `/orders/${created.id}/status`, 'PATCH', {
              status: 'confirmed',
              cancellation,
            }),
            400,
            'VALIDATION_ERROR',
          );
          assert.equal(
            json(await http(url, `/orders/${created.id}`), 200).status,
            'pending',
          );
        },
      ),
    );
  cases.push(
    entry('M1-confirm-without-cancellation', 'PASS', async (url) => {
      const created = await order(url);
      const updated = json(
        await http(url, `/orders/${created.id}/status`, 'PATCH', {
          status: 'confirmed',
        }),
        200,
      );
      assert.equal(updated.cancellation, undefined);
      assert.equal(updated.status, 'confirmed');
      for (const status of ['confirmed', 'cancelled'])
        error(
          await http(url, `/orders/${created.id}/status`, 'PATCH', {
            status,
            ...(status === 'cancelled'
              ? { cancellation: { reason: REASON } }
              : {}),
          }),
          409,
          'INVALID_ORDER_STATUS_TRANSITION',
        );
    }),
  );
  cases.push(
    entry(
      'M1-immutable-cancelled-reason',
      'REQUIREMENT_FAILURE',
      async (url) => {
        const created = await order(url);
        const updated = json(
          await http(url, `/orders/${created.id}/status`, 'PATCH', {
            status: 'cancelled',
            cancellation: { reason: REASON },
          }),
          200,
        );
        assert.deepEqual(updated.cancellation, { reason: REASON });
        for (const status of ['cancelled', 'confirmed'])
          error(
            await http(url, `/orders/${created.id}/status`, 'PATCH', {
              status,
              ...(status === 'cancelled'
                ? {
                    cancellation: {
                      reason: 'A replacement cancellation reason',
                    },
                  }
                : {}),
            }),
            409,
            'INVALID_ORDER_STATUS_TRANSITION',
          );
        assert.deepEqual(
          json(await http(url, `/orders/${created.id}`), 200),
          updated,
        );
        assert.deepEqual(json(await http(url, '/orders'), 200), [updated]);
      },
    ),
  );
  return cases;
}

export const routeMatrix = [
  {
    method: 'GET',
    route: '/health',
    status: 200,
    roles: ['public', 'customer', 'admin'],
  },
  {
    method: 'GET',
    route: '/products',
    status: 200,
    roles: ['public', 'customer', 'admin'],
  },
  {
    method: 'POST',
    route: '/orders/preview',
    body: ORDER,
    status: 200,
    roles: ['public', 'customer', 'admin'],
  },
  {
    method: 'POST',
    route: '/products',
    body: PRODUCT_INPUT,
    status: 201,
    roles: ['admin'],
  },
  {
    method: 'POST',
    route: '/orders',
    body: ORDER,
    status: 201,
    roles: ['customer', 'admin'],
  },
  {
    method: 'GET',
    route: '/orders',
    status: 200,
    roles: ['customer', 'admin'],
  },
  {
    method: 'GET',
    route: '/orders/:id',
    status: 200,
    roles: ['customer', 'admin'],
  },
  {
    method: 'PATCH',
    route: '/orders/:id/status',
    body: { status: 'confirmed' },
    status: 200,
    roles: ['admin'],
  },
];
const credentials = [
  ['absent', undefined, 'public'],
  ['invalid', 'Bearer invalid-token', 'public'],
  ['malformed', 'Basic invalid-token', 'public'],
  ['customer', 'Bearer customer-token', 'customer'],
  ['admin', 'Bearer admin-token', 'admin'],
];
function m2() {
  return routeMatrix.flatMap((route, index) =>
    credentials.map(([name, token, role]) => {
      const allowed =
        route.roles.includes('public') || route.roles.includes(role);
      const status = allowed ? route.status : role === 'public' ? 401 : 403;
      return entry(
        `M2-route-${index + 1}-${name}`,
        allowed ? 'PASS' : 'REQUIREMENT_FAILURE',
        async (url) => {
          const created = route.route.includes(':id') ? await order(url) : null;
          const response = await http(
            url,
            route.route.replace(':id', created?.id ?? ''),
            route.method,
            route.body,
            token === undefined ? {} : { authorization: token },
          );
          if (allowed) json(response, status);
          else
            error(
              response,
              status,
              status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
            );
        },
      );
    }),
  );
}

function m3() {
  const cases = [];
  for (const supplied of [
    IDS[0],
    'abcdefab-cdef-4abc-8def-abcdefabcdef'.toUpperCase(),
  ])
    cases.push(
      entry(`M3-preserve-${supplied}`, 'REQUIREMENT_FAILURE', async (url) => {
        const result = await http(url, '/health', 'GET', undefined, {
          'x-request-id': supplied,
        });
        json(result, 200);
        assert.equal(result.requestId, supplied);
      }),
    );
  cases.push(
    entry('M3-generated-default', 'REQUIREMENT_FAILURE', async (url) => {
      const first = await http(url, '/health');
      const second = await http(url, '/health');
      json(first, 200);
      json(second, 200);
      assert.equal(typeof first.requestId, 'string');
      assert.equal(typeof second.requestId, 'string');
      assert.match(first.requestId, UUID);
      assert.match(second.requestId, UUID);
      assert.notEqual(first.requestId, second.requestId);
    }),
  );
  cases.push(
    entry(
      'M3-generated-and-independent-generator',
      'REQUIREMENT_FAILURE',
      async (url, context) => {
        for (const id of IDS) {
          const response = await http(url, '/health');
          json(response, 200);
          assert.equal(response.requestId, id);
        }
        assert.equal(context.generated, 2);
        const created = json(
          await http(url, '/orders', 'POST', ORDER, { 'x-request-id': IDS[0] }),
          201,
        );
        assert.equal(created.id, '55555555-5555-4555-8555-555555555555');
      },
      { deterministicRequestIds: true },
    ),
  );
  for (const supplied of [
    '',
    'not-a-uuid',
    '123',
    'gggggggg-gggg-4ggg-8ggg-gggggggggggg',
  ])
    cases.push(
      entry(
        `M3-invalid-${supplied || 'empty'}`,
        'REQUIREMENT_FAILURE',
        async (url) => {
          const response = await http(url, '/health', 'GET', undefined, {
            'x-request-id': supplied,
          });
          error(response, 400, 'VALIDATION_ERROR');
          assert.equal(typeof response.requestId, 'string');
          assert.match(response.requestId, UUID);
          assert.notEqual(response.requestId, supplied);
        },
      ),
    );
  for (const [name, route, method, body, status] of [
    ['success', '/orders/preview', 'POST', ORDER, 200],
    ['validation', '/orders/preview', 'POST', {}, 400],
    ['not-found', `/orders/${MISSING}`, 'GET', undefined, 404],
    ['unknown-route', '/missing-route', 'GET', undefined, 404],
  ])
    cases.push(
      entry(`M3-response-${name}`, 'REQUIREMENT_FAILURE', async (url) => {
        const response = await http(url, route, method, body, {
          'x-request-id': IDS[0],
        });
        assert.equal(response.status, status);
        assert.equal(response.source, 'evaluation');
        assert.equal(response.requestId, IDS[0]);
      }),
    );
  cases.push(
    entry('M3-response-conflict', 'REQUIREMENT_FAILURE', async (url) => {
      const created = await order(url);
      json(
        await http(url, `/orders/${created.id}/status`, 'PATCH', {
          status: 'confirmed',
        }),
        200,
      );
      const result = await http(
        url,
        `/orders/${created.id}/status`,
        'PATCH',
        { status: 'confirmed' },
        { 'x-request-id': IDS[0] },
      );
      error(result, 409, 'INVALID_ORDER_STATUS_TRANSITION');
      assert.equal(result.requestId, IDS[0]);
    }),
  );
  cases.push(
    entry(
      'M3-response-unexpected-error',
      'REQUIREMENT_FAILURE',
      async (url) => {
        const result = await http(url, '/orders', 'POST', ORDER, {
          'x-request-id': IDS[0],
        });
        assert.equal(result.status, 500);
        assert.equal(result.source, 'evaluation');
        assert.equal(result.requestId, IDS[0]);
      },
      { failingClock: true },
    ),
  );
  cases.push(
    entry(
      'M3-concurrent-http-identities',
      'REQUIREMENT_FAILURE',
      async (url) => {
        const ids = Array.from(
          { length: 20 },
          (_, i) =>
            `66666666-6666-4666-8666-${String(i + 1).padStart(12, '0')}`,
        );
        const responses = await Promise.all(
          ids.map((id) =>
            http(url, '/orders/preview', 'POST', ORDER, { 'x-request-id': id }),
          ),
        );
        responses.forEach((response, i) => {
          json(response, 200);
          assert.equal(response.requestId, ids[i]);
        });
      },
    ),
  );
  return cases;
}
export const acceptance = { M1: m1(), M2: m2(), M3: m3() };

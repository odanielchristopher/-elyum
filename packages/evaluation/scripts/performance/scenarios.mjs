import {
  B2_BODY,
  B2_INPUT,
  B3_BODY,
  B3_INPUT,
} from '../../tests/fixtures/baseline.fixture.ts';

export const TREATMENTS = {
  EF: 'elyum-fastify',
  FN: 'fastify-native',
  EE: 'elyum-express',
  EN: 'express-native',
};
export const SCENARIOS = {
  B1: {
    method: 'GET',
    route: '/health',
    status: 200,
    body: { status: 'ok', version: '0.1.0' },
  },
  B2: {
    method: 'POST',
    route: '/orders/preview',
    status: 200,
    input: B2_INPUT,
    body: B2_BODY,
  },
  B3: {
    method: 'POST',
    route: '/orders/preview',
    status: 400,
    input: B3_INPUT,
    body: B3_BODY,
  },
};

export function validateResponses(responses) {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    const observed = responses[name];
    if (
      !observed ||
      observed.status !== scenario.status ||
      observed.contentType !== 'application/json' ||
      observed.source !== 'evaluation' ||
      observed.body !== JSON.stringify(scenario.body)
    ) {
      throw new Error(
        `Response mismatch for ${name}: ${JSON.stringify(observed)}`,
      );
    }
  }
  return responses;
}

export async function verifyResponses(baseUrl, timeoutMs = 5000) {
  const responses = {};
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    const response = await fetch(`${baseUrl}${scenario.route}`, {
      method: scenario.method,
      headers: { 'content-type': 'application/json' },
      body:
        scenario.input === undefined
          ? undefined
          : JSON.stringify(scenario.input),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const observed = {
      status: response.status,
      contentType: response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase(),
      source: response.headers.get('x-request-source'),
      body: await response.text(),
    };
    responses[name] = observed;
  }
  return validateResponses(responses);
}

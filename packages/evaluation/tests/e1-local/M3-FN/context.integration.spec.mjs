import { createRequire } from 'node:module';
import path from 'node:path';

import { expect, it } from 'vitest';

const { assertM3UseCaseOverlap } = await import(
  path.join(
    process.env.ELYUM_E1_SUPPORT,
    'scripts/modifiability/local-criteria.mjs',
  )
);
const require = createRequire(import.meta.url);
const {
  PreviewOrderUseCase,
} = require('../../../dist/fastify-native/src/application/usecases/orders/preview-order.usecase.js');
const {
  currentRequestId,
} = require('../../../dist/fastify-native/src/fastify/request-context.js');
const {
  startApplication,
} = require('../../../dist/fastify-native/src/index.js');

it('M3 asynchronous use-case context contract', async () => {
  await assertM3UseCaseOverlap(async (probe) => {
    const original = PreviewOrderUseCase.prototype.execute;
    PreviewOrderUseCase.prototype.execute = async function (input) {
      await probe(input, currentRequestId);
      return original.call(this, input);
    };
    try {
      const app = await startApplication({
        host: '127.0.0.1',
        port: 0,
        logger: false,
      });
      return {
        ...app,
        close: async () => {
          try {
            await app.close();
          } finally {
            PreviewOrderUseCase.prototype.execute = original;
          }
        },
      };
    } catch (error) {
      PreviewOrderUseCase.prototype.execute = original;
      throw error;
    }
  });
});

it.each([
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
  '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
])(
  'should preserve a valid UUID without restricting request identity to v4: %s',
  async (id) => {
    const app = await startApplication({
      host: '127.0.0.1',
      port: 0,
      logger: false,
    });
    try {
      const response = await fetch(app.baseUrl + '/health', {
        headers: { 'x-request-id': id },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('x-request-id')).toBe(id);
      expect(response.headers.get('x-request-source')).toBe('evaluation');
    } finally {
      await app.close();
    }
  },
);

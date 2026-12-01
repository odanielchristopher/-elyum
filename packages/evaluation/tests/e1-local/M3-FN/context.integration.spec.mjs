import { createRequire } from 'node:module';
import path from 'node:path';

import { it } from 'vitest';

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

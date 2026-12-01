import { createRequire } from 'node:module';
import path from 'node:path';

import { it } from 'vitest';

const { assertM1Domain } = await import(
  path.join(
    process.env.ELYUM_E1_SUPPORT,
    'scripts/modifiability/local-criteria.mjs',
  )
);
const require = createRequire(import.meta.url);
const {
  Order,
} = require('../../../dist/fastify-native/src/domain/entities/order.entity.js');
const input = {
  id: 'order',
  customerId: 'customer',
  items: [{ productId: 'product', quantity: 1, unitPriceInCents: 100 }],
  createdAt: new Date('2026-01-01'),
};

it('M1 domain invariant contract', () => {
  assertM1Domain({
    pending: () => new Order(input),
    restoreCancelled: (reason) =>
      new Order({ ...input, status: 'cancelled', cancellation: { reason } }),
    restoreConfirmed: (cancellation) =>
      new Order({ ...input, status: 'confirmed', cancellation }),
    cancel: (order, reason) => order.transitionTo('cancelled', { reason }),
    transition: (order, status, reason) =>
      order.transitionTo(status, { reason }),
    reason: (order) => order.cancellation?.reason,
    tryMutateExposedCancellation: (order, reason) => {
      try {
        order.cancellation.reason = reason;
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
      }
    },
  });
});

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import z from 'zod';

import type { IdGenerator } from '../application/contracts/id-generator';

const context = new AsyncLocalStorage<string>();

export function currentRequestId(): string | undefined {
  return context.getStore();
}

const requestIdSchema = z.uuid();

export function registerRequestContext(
  app: FastifyInstance,
  generator: IdGenerator = { generate: randomUUID },
) {
  app.addHook('onRequest', (request, reply, done) => {
    const supplied = request.headers['x-request-id'];
    const valid =
      typeof supplied === 'string' &&
      requestIdSchema.safeParse(supplied.toLowerCase()).success;
    const id = valid ? supplied : generator.generate();
    reply.header('X-Request-Id', id);
    if (supplied !== undefined && !valid) {
      void reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Invalid request ID.',
        errors: [
          {
            field: 'x-request-id',
            code: 'invalid_format',
            message: 'Request ID must be a UUID.',
          },
        ],
      });
      return;
    }
    request.headers['x-request-id'] = id;
    context.run(id, done);
  });
}

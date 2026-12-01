import type { onRequestHookHandler } from 'fastify';

type Role = 'customer' | 'admin';

export function authorize(...allowed: Role[]): onRequestHookHandler {
  return async (request, reply) => {
    const credential = request.headers.authorization;
    const role =
      credential === 'Bearer admin-token'
        ? 'admin'
        : credential === 'Bearer customer-token'
          ? 'customer'
          : undefined;
    if (!role) {
      await reply.code(401).send({
        code: 'UNAUTHORIZED',
        message: 'A valid bearer credential is required.',
      });
      return;
    }
    if (!allowed.includes(role)) {
      await reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'This role cannot access the route.',
      });
    }
  };
}

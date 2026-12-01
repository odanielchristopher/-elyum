import type { RouteHandlerMethod } from 'fastify';

import type { UpdateOrderStatusUseCase } from '../../../application/usecases/orders/update-order-status.usecase';
import { orderIdSchema } from '../../schemas/orders/order-id.schema';
import { updateOrderStatusSchema } from '../../schemas/orders/update-order-status.schema';

export function updateOrderStatusHandler(
  useCase: UpdateOrderStatusUseCase,
): RouteHandlerMethod {
  return async (request, reply) => {
    const orderId = orderIdSchema.parse((request.params as { id: string }).id);
    const input = updateOrderStatusSchema.parse(request.body);
    const result = await useCase.execute({
      orderId,
      status: input.status,
      cancellation: input.cancellation,
    });
    return reply.code(200).send(result);
  };
}

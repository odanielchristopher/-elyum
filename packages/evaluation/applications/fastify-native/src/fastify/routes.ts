import type { FastifyInstance } from 'fastify';

import type { composeApplication } from '../composition';
import { healthHandler } from '../presentation/handlers/health.handler';
import { createOrderHandler } from '../presentation/handlers/orders/create-order.handler';
import { getOrderHandler } from '../presentation/handlers/orders/get-order.handler';
import { listOrdersHandler } from '../presentation/handlers/orders/list-orders.handler';
import { previewOrderHandler } from '../presentation/handlers/orders/preview-order.handler';
import { updateOrderStatusHandler } from '../presentation/handlers/orders/update-order-status.handler';
import { createProductHandler } from '../presentation/handlers/products/create-product.handler';
import { listProductsHandler } from '../presentation/handlers/products/list-products.handler';

import { authorize } from './authorize.hook';

export function registerRoutes(
  app: FastifyInstance,
  useCases: ReturnType<typeof composeApplication>,
) {
  app.get('/health', healthHandler);
  app.post(
    '/products',
    { onRequest: authorize('admin') },
    createProductHandler(useCases.createProduct),
  );
  app.get('/products', listProductsHandler(useCases.listProducts));
  app.post(
    '/orders',
    { onRequest: authorize('customer', 'admin') },
    createOrderHandler(useCases.createOrder),
  );
  app.post('/orders/preview', previewOrderHandler(useCases.previewOrder));
  app.get(
    '/orders',
    { onRequest: authorize('customer', 'admin') },
    listOrdersHandler(useCases.listOrders),
  );
  app.get(
    '/orders/:id',
    { onRequest: authorize('customer', 'admin') },
    getOrderHandler(useCases.getOrder),
  );
  app.patch(
    '/orders/:id/status',
    { onRequest: authorize('admin') },
    updateOrderStatusHandler(useCases.updateOrderStatus),
  );
}

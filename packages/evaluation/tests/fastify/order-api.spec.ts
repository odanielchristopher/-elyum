import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CreateOrderUseCase } from '../../applications/elyum-fastify/src/application/usecases/orders/create-order.usecase';
import { GetOrderUseCase } from '../../applications/elyum-fastify/src/application/usecases/orders/get-order.usecase';
import { ListOrdersUseCase } from '../../applications/elyum-fastify/src/application/usecases/orders/list-orders.usecase';
import { PreviewOrderUseCase } from '../../applications/elyum-fastify/src/application/usecases/orders/preview-order.usecase';
import { UpdateOrderStatusUseCase } from '../../applications/elyum-fastify/src/application/usecases/orders/update-order-status.usecase';
import { CreateProductUseCase } from '../../applications/elyum-fastify/src/application/usecases/products/create-product.usecase';
import { ListProductsUseCase } from '../../applications/elyum-fastify/src/application/usecases/products/list-products.usecase';
import {
  buildApplication,
  startApplication,
} from '../../applications/elyum-fastify/src/fastify';
import { CreateOrderController } from '../../applications/elyum-fastify/src/presentation/controllers/orders/create-order.controller';
import { GetOrderController } from '../../applications/elyum-fastify/src/presentation/controllers/orders/get-order.controller';
import { ListOrdersController } from '../../applications/elyum-fastify/src/presentation/controllers/orders/list-orders.controller';
import { PreviewOrderController } from '../../applications/elyum-fastify/src/presentation/controllers/orders/preview-order.controller';
import { UpdateOrderStatusController } from '../../applications/elyum-fastify/src/presentation/controllers/orders/update-order-status.controller';
import { CreateProductController } from '../../applications/elyum-fastify/src/presentation/controllers/products/create-product.controller';
import { ListProductsController } from '../../applications/elyum-fastify/src/presentation/controllers/products/list-products.controller';

function defineConstructorMetadataForVitest(): void {
  // Vite does not emit design:paramtypes. Production tsc builds do.
  Reflect.defineMetadata('design:paramtypes', [Object], PreviewOrderUseCase);
  Reflect.defineMetadata(
    'design:paramtypes',
    [PreviewOrderUseCase],
    PreviewOrderController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [Object, Object, Object, Object],
    CreateOrderUseCase,
  );
  Reflect.defineMetadata('design:paramtypes', [Object], GetOrderUseCase);
  Reflect.defineMetadata('design:paramtypes', [Object], ListOrdersUseCase);
  Reflect.defineMetadata(
    'design:paramtypes',
    [Object],
    UpdateOrderStatusUseCase,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [Object, Object, Object],
    CreateProductUseCase,
  );
  Reflect.defineMetadata('design:paramtypes', [Object], ListProductsUseCase);
  Reflect.defineMetadata(
    'design:paramtypes',
    [CreateOrderUseCase],
    CreateOrderController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [CreateProductUseCase],
    CreateProductController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [ListProductsUseCase],
    ListProductsController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [GetOrderUseCase],
    GetOrderController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [ListOrdersUseCase],
    ListOrdersController,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [UpdateOrderStatusUseCase],
    UpdateOrderStatusController,
  );
}

type TestApplication = ReturnType<typeof buildApplication>;

async function createProduct(application: TestApplication) {
  const response = await application.inject({
    headers: { authorization: 'Bearer admin-token' },
    method: 'POST',
    url: '/products',
    payload: {
      name: 'Keyboard',
      description: 'Mechanical keyboard',
      priceInCents: 25_000,
    },
  });

  expect(response.statusCode).toBe(201);
  return response.json<{ id: string }>();
}

async function createOrder(application: TestApplication, productId: string) {
  const response = await application.inject({
    headers: { authorization: 'Bearer admin-token' },
    method: 'POST',
    url: '/orders',
    payload: {
      customerId: '93464e3f-01cf-47f2-8608-62c82a1ff25c',
      items: [{ productId, quantity: 2 }],
    },
  });

  expect(response.statusCode).toBe(201);
  return response.json<{ id: string; status: string; totalInCents: number }>();
}

describe('Fastify order API', () => {
  const applications: ReturnType<typeof buildApplication>[] = [];

  beforeEach(() => {
    defineConstructorMetadataForVitest();
  });

  afterEach(async () => {
    await Promise.all(
      applications.splice(0).map((application) => application.close()),
    );
  });

  it('should start on an ephemeral port with injected time and IDs', async () => {
    const running = await startApplication({
      host: '127.0.0.1',
      port: 0,
      logger: false,
      clock: { now: () => new Date('2026-02-01T12:00:00.000Z') },
      idGenerator: { generate: () => '44444444-4444-4444-8444-444444444444' },
    });
    try {
      const response = await fetch(`${running.baseUrl}/products`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Lamp',
          description: '',
          priceInCents: 100,
        }),
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        id: '44444444-4444-4444-8444-444444444444',
        createdAt: '2026-02-01T12:00:00.000Z',
      });
    } finally {
      await running.close();
    }
  });

  it('should serve health, seeded preview and the frozen validation response', async () => {
    const app = buildApplication();
    applications.push(app);
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.json()).toEqual({ status: 'ok', version: '0.1.0' });
    const preview = await app.inject({
      method: 'POST',
      url: '/orders/preview',
      payload: {
        customerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        items: [
          { productId: '11111111-1111-4111-8111-111111111111', quantity: 2 },
        ],
      },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({ totalInCents: 50000 });
    const invalid = await app.inject({
      method: 'POST',
      url: '/orders/preview',
      payload: {
        customerId: 'invalid-customer-id',
        items: [{ productId: 'invalid-product-id', quantity: 0 }],
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Validation failed with 3 errors',
      errors: [
        {
          field: 'customerId',
          code: 'invalid_format',
          message: 'Invalid customer ID.',
        },
        {
          field: 'items.0.productId',
          code: 'invalid_format',
          message: 'Invalid product ID.',
        },
        {
          field: 'items.0.quantity',
          code: 'too_small',
          message: 'Quantity must be a positive integer.',
        },
      ],
    });
  });

  it('should create a product and use its catalog price in a new order', async () => {
    const application = buildApplication();
    applications.push(application);

    const product = await createProduct(application);
    const order = await createOrder(application, product.id);

    expect(order).toMatchObject({
      customerId: '93464e3f-01cf-47f2-8608-62c82a1ff25c',
      status: 'pending',
      totalInCents: 50_000,
      items: [
        {
          productId: product.id,
          quantity: 2,
          unitPriceInCents: 25_000,
        },
      ],
    });
  });

  it('should register read and status routes against the same in-memory state', async () => {
    const application = buildApplication();
    applications.push(application);
    const product = await createProduct(application);
    const order = await createOrder(application, product.id);

    const getResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'GET',
      url: `/orders/${order.id}`,
    });
    const listResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'GET',
      url: '/orders',
    });
    const updateResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'PATCH',
      url: `/orders/${order.id}/status`,
      payload: { status: 'confirmed' },
    });

    expect(getResponse.statusCode).toBe(200);
    expect(getResponse.json()).toMatchObject({ id: order.id });
    expect(listResponse.statusCode).toBe(200);
    expect(listResponse.json()).toEqual([
      expect.objectContaining({ id: order.id }),
    ]);
    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.json()).toMatchObject({
      id: order.id,
      status: 'confirmed',
    });
  });

  it('should map validation and application errors to HTTP responses', async () => {
    const application = buildApplication();
    applications.push(application);

    const invalidProductResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'POST',
      url: '/products',
      payload: { name: '', description: '', priceInCents: 0 },
    });
    const missingOrderResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'GET',
      url: '/orders/93464e3f-01cf-47f2-8608-62c82a1ff25c',
    });

    expect(invalidProductResponse.statusCode).toBe(400);
    expect(invalidProductResponse.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(missingOrderResponse.statusCode).toBe(404);
    expect(missingOrderResponse.json()).toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
  });

  it('should map duplicate products and invalid transitions to conflicts', async () => {
    const application = buildApplication();
    applications.push(application);
    const product = await createProduct(application);
    const order = await createOrder(application, product.id);

    const duplicateProductResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'POST',
      url: '/products',
      payload: {
        name: 'keyboard',
        description: 'Duplicate keyboard',
        priceInCents: 30_000,
      },
    });
    await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'PATCH',
      url: `/orders/${order.id}/status`,
      payload: { status: 'confirmed' },
    });
    const invalidTransitionResponse = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'PATCH',
      url: `/orders/${order.id}/status`,
      payload: { status: 'cancelled' },
    });

    expect(duplicateProductResponse.statusCode).toBe(409);
    expect(duplicateProductResponse.json()).toMatchObject({
      code: 'PRODUCT_ALREADY_EXISTS',
    });
    expect(invalidTransitionResponse.statusCode).toBe(409);
    expect(invalidTransitionResponse.json()).toMatchObject({
      code: 'INVALID_ORDER_STATUS_TRANSITION',
    });
  });

  it('should expose authorized order routes and the native source hook', async () => {
    const application = buildApplication();
    applications.push(application);

    const response = await application.inject({
      headers: { authorization: 'Bearer admin-token' },
      method: 'GET',
      url: '/orders',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-source']).toBe('evaluation');
  });
});

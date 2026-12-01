import { DomainValidationError } from '../errors/domain-validation.error';
import { InvalidOrderStatusTransitionError } from '../errors/invalid-order-status-transition.error';

export type OrderStatus = 'pending' | 'confirmed' | 'cancelled';

export type OrderItem = {
  productId: string;
  quantity: number;
  unitPriceInCents: number;
};

export type OrderInput = {
  id: string;
  customerId: string;
  items: readonly OrderItem[];
  status?: OrderStatus;
  createdAt: Date;
  cancellation?: { reason: string } | undefined;
};

export class Order {
  readonly id: string;
  readonly customerId: string;
  readonly items: ReadonlyArray<Readonly<OrderItem>>;
  readonly status: OrderStatus;
  readonly createdAt: Date;
  readonly totalInCents: number;
  readonly cancellation?: Readonly<{ reason: string }>;

  constructor(input: OrderInput) {
    if (!input.id) {
      throw new DomainValidationError('Order ID is required.');
    }

    if (!input.customerId) {
      throw new DomainValidationError('Order customer ID is required.');
    }

    if (input.items.length === 0) {
      throw new DomainValidationError(
        'An order must contain at least one item.',
      );
    }

    const items = input.items.map((item) => {
      if (!item.productId) {
        throw new DomainValidationError('Order item product ID is required.');
      }

      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new DomainValidationError(
          'Order item quantity must be a positive integer.',
        );
      }

      if (
        !Number.isInteger(item.unitPriceInCents) ||
        item.unitPriceInCents <= 0
      ) {
        throw new DomainValidationError(
          'Order item price must be a positive integer expressed in cents.',
        );
      }

      return Object.freeze({ ...item });
    });

    this.id = input.id;
    this.customerId = input.customerId;
    this.items = Object.freeze(items);
    this.status = input.status ?? 'pending';
    if (this.status === 'cancelled') {
      const reason = input.cancellation?.reason;
      if (
        typeof reason !== 'string' ||
        reason.trim().length < 10 ||
        reason.trim().length > 200
      ) {
        throw new DomainValidationError(
          'Cancellation reason must contain between 10 and 200 characters.',
        );
      }
      this.cancellation = Object.freeze({ reason: reason.trim() });
      Object.defineProperty(this, 'cancellation', {
        writable: false,
        configurable: false,
      });
    } else if (input.cancellation !== undefined) {
      throw new DomainValidationError(
        'Cancellation is only allowed for cancelled orders.',
      );
    }
    this.createdAt = new Date(input.createdAt);
    this.totalInCents = items.reduce(
      (total, item) => total + item.quantity * item.unitPriceInCents,
      0,
    );
  }

  transitionTo(
    status: Exclude<OrderStatus, 'pending'>,
    cancellation?: { reason: string },
  ): Order {
    if (this.status !== 'pending') {
      throw new InvalidOrderStatusTransitionError(this.status, status);
    }

    return new Order({
      id: this.id,
      customerId: this.customerId,
      items: this.items,
      status,
      cancellation,
      createdAt: this.createdAt,
    });
  }
}

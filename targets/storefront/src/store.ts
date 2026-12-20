import type { Order, Payment, Refund, Shipment, Subscription } from "./domain.ts";

type Row = { id: string; status: string };

/** Keeps copies, so a change only lasts once it is passed to `save`. */
export class Repository<T extends Row> {
  private readonly rows = new Map<string, T>();

  get(id: string): T | undefined {
    const row = this.rows.get(id);
    return row === undefined ? undefined : { ...row };
  }

  save(row: T): void {
    this.rows.set(row.id, { ...row });
  }

  all(): T[] {
    return [...this.rows.values()].map((row) => ({ ...row }));
  }
}

export interface Store {
  readonly orders: Repository<Order>;
  readonly payments: Repository<Payment>;
  readonly refunds: Repository<Refund>;
  readonly shipments: Repository<Shipment>;
  readonly subscriptions: Repository<Subscription>;
  hasProcessed(eventId: string): boolean;
  markProcessed(eventId: string): void;
}

export function createStore(): Store {
  const processed = new Set<string>();
  return {
    orders: new Repository<Order>(),
    payments: new Repository<Payment>(),
    refunds: new Repository<Refund>(),
    shipments: new Repository<Shipment>(),
    subscriptions: new Repository<Subscription>(),
    hasProcessed: (eventId) => processed.has(eventId),
    markProcessed: (eventId) => {
      processed.add(eventId);
    },
  };
}

export type EventMap = {
  "order.created": { orderId: string; customerId: string; amount: number };
  "order.cancelled": { orderId: string };
  "payment.captured": { orderId: string };
  "shipment.requested": { orderId: string };
  "shipment.delivered": { orderId: string };
  "refund.requested": { refundId: string; orderId: string; amount: number };
  "refund.completed": { refundId: string; orderId: string };
  "subscription.started": { subscriptionId: string; customerId: string; plan: string };
  "subscription.renewed": { subscriptionId: string };
  "subscription.cancelled": { subscriptionId: string };
};

export type EventType = keyof EventMap;

export type Payload = Readonly<Record<string, unknown>>;

export type AppEvent<P = Payload> = {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly correlationId: string;
  readonly causationIds: readonly string[];
  readonly occurredAt: number;
  readonly payload: P;
};

export type Handler<K extends EventType> = (event: AppEvent<EventMap[K]>) => void | Promise<void>;

export interface Bus {
  on<K extends EventType>(type: K, handler: Handler<K>): void;
  dispatch(event: AppEvent): Promise<readonly AppEvent[]>;
  publish<K extends EventType>(type: K, payload: EventMap[K], cause: AppEvent): void;
}

/** Builds the event a handler emits. The id depends only on the causing event and the type. */
export function deriveEvent<K extends EventType>(
  type: K,
  payload: EventMap[K],
  cause: AppEvent,
): AppEvent<EventMap[K]> {
  return {
    id: `${cause.id}:${type}`,
    type,
    source: "storefront",
    correlationId: cause.correlationId,
    causationIds: [cause.id],
    occurredAt: cause.occurredAt + 1,
    payload,
  };
}

export function createBus(): Bus {
  const registry = new Map<string, Array<(event: AppEvent) => void | Promise<void>>>();
  let outbox: AppEvent[] = [];

  function on<K extends EventType>(type: K, handler: Handler<K>): void {
    const list = registry.get(type) ?? [];
    list.push((event) => handler(event as AppEvent<EventMap[K]>));
    registry.set(type, list);
  }

  function publish<K extends EventType>(type: K, payload: EventMap[K], cause: AppEvent): void {
    outbox.push(deriveEvent(type, payload, cause));
  }

  async function dispatch(event: AppEvent): Promise<readonly AppEvent[]> {
    outbox = [];
    for (const handler of registry.get(event.type) ?? []) {
      await handler(event);
    }
    const emitted = outbox;
    outbox = [];
    return emitted;
  }

  return { on, dispatch, publish };
}

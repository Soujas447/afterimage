/** Tiny in-memory target adapters shared by the lab tests. Not used outside tests. */
import type {
  DomainEvent,
  Effect,
  Entity,
  Invariant,
  Scenario,
  TargetAdapter,
  World,
} from "../model/types.ts";

export interface Store {
  readonly entities: Map<string, Entity>;
  readonly effects: Effect[];
  readonly seen: Set<string>;
  readonly counters: Map<string, number>;
  last: string | null;
}

export type Handler = (store: Store, event: DomainEvent) => readonly DomainEvent[];

export function event(id: string, type: string, causes: readonly string[] = []): DomainEvent {
  return {
    id,
    type,
    source: "test",
    correlationId: "order-1",
    causationIds: causes,
    occurredAt: 0,
    payload: {},
  };
}

export function put(store: Store, kind: string, id: string, state: string, event: DomainEvent): void {
  store.entities.set(`${kind}/${id}`, { kind, id, state, fields: { lastEventId: event.id } });
}

export function stateOf(store: Store, kind: string, id: string): string | undefined {
  return store.entities.get(`${kind}/${id}`)?.state;
}

export function record(store: Store, kind: string, key: string, event: DomainEvent): void {
  store.effects.push({ kind, key, eventId: event.id });
}

export function requireOrder(store: Store, state: string): void {
  if (stateOf(store, "order", "o-1") !== state) throw new Error(`order is not ${state}`);
}

export function scriptedWorld(handlers: Readonly<Record<string, Handler>>): World {
  const store: Store = {
    entities: new Map(),
    effects: [],
    seen: new Set(),
    counters: new Map(),
    last: null,
  };
  return {
    deliver: async (incoming) => {
      const emitted = handlers[incoming.type]?.(store, incoming) ?? [];
      store.last = incoming.id;
      return emitted;
    },
    snapshot: () => ({
      entities: [...store.entities.values()].map((entity) => ({ ...entity })),
      effects: store.effects.map((effect) => ({ ...effect })),
    }),
  };
}

export function adapterOf(
  name: string,
  handlers: Readonly<Record<string, Handler>>,
  scenarios: readonly Scenario[],
  statedInvariants: readonly Invariant[] = [],
): TargetAdapter {
  return { name, createWorld: () => scriptedWorld(handlers), scenarios, statedInvariants };
}

/** Runs a handler once per event id, remembering it only after it succeeds. */
export const once =
  (handler: Handler): Handler =>
  (store, incoming) => {
    if (store.seen.has(incoming.id)) return [];
    const emitted = handler(store, incoming);
    store.seen.add(incoming.id);
    return emitted;
  };

/** Throws on the first `failures` attempts at an event. */
export const flaky =
  (failures: number, handler: Handler): Handler =>
  (store, incoming) => {
    const attempts = store.counters.get(incoming.id) ?? 0;
    store.counters.set(incoming.id, attempts + 1);
    if (attempts < failures) throw new Error("temporarily unavailable");
    return handler(store, incoming);
  };

export const placeOrder: Handler = (store, incoming) => {
  put(store, "order", "o-1", "placed", incoming);
  return [];
};

export const capturePayment: Handler = (store, incoming) => {
  requireOrder(store, "placed");
  record(store, "charge", "o-1", incoming);
  put(store, "order", "o-1", "paid", incoming);
  return [];
};

export const notifyCustomer: Handler = (store, incoming) => {
  record(store, "email", "o-1", incoming);
  return [];
};

export const shipOrder: Handler = (store, incoming) => {
  requireOrder(store, "paid");
  put(store, "order", "o-1", "shipped", incoming);
  return [];
};

export const cancelOrder: Handler = (store, incoming) => {
  put(store, "order", "o-1", "cancelled", incoming);
  return [];
};

/** Charges every time it is told to, with no guard. */
export const chargeEveryTime: Handler = (store, incoming) => {
  record(store, "charge", "o-1", incoming);
  put(store, "order", "o-1", "paid", incoming);
  return [];
};

/** Idempotent, and retries whatever arrives too early by throwing. */
export const correctHandlers: Readonly<Record<string, Handler>> = {
  OrderPlaced: once(placeOrder),
  PaymentCaptured: once(capturePayment),
  CustomerNotified: once(notifyCustomer),
  OrderShipped: once(shipOrder),
};

/** The customer is told twice when the notification is handled anywhere but after payment. */
export const orderSensitiveHandlers: Readonly<Record<string, Handler>> = {
  ...correctHandlers,
  CustomerNotified: once((store, incoming) => {
    notifyCustomer(store, incoming);
    if (stateOf(store, "order", "o-1") !== "paid") notifyCustomer(store, incoming);
    return [];
  }),
};

/** Placing an order again resets it, even after it was cancelled. */
export const resurrectingHandlers: Readonly<Record<string, Handler>> = {
  OrderPlaced: placeOrder,
  OrderCancelled: cancelOrder,
};

/** Payment is not idempotent. */
export const doubleChargeHandlers: Readonly<Record<string, Handler>> = {
  ...correctHandlers,
  PaymentCaptured: chargeEveryTime,
};

/**
 * Payment is deduplicated, except that an immediate repeat is taken for an in-flight retry and
 * runs again. Only the same event twice in a row, as after a lost acknowledgement, charges twice.
 */
export const retryConfusedHandlers: Readonly<Record<string, Handler>> = {
  ...correctHandlers,
  PaymentCaptured: (store, incoming) => {
    if (store.seen.has(incoming.id) && store.last !== incoming.id) return [];
    store.seen.add(incoming.id);
    return chargeEveryTime(store, incoming);
  },
};

/** Two independent branches after the order is placed, then a shipment that needs payment. */
export const orderFlow: Scenario = {
  id: "order-flow",
  title: "Place, pay, notify, ship",
  events: [
    event("o-1", "OrderPlaced"),
    event("pay-1", "PaymentCaptured", ["o-1"]),
    event("note-1", "CustomerNotified", ["o-1"]),
    event("ship-1", "OrderShipped", ["pay-1"]),
  ],
};

/** Placing then cancelling an order. */
export const cancelFlow: Scenario = {
  id: "cancel-flow",
  title: "Place then cancel",
  events: [event("o-1", "OrderPlaced"), event("c-1", "OrderCancelled", ["o-1"])],
};

/** Placing then paying an order. */
export const payFlow: Scenario = {
  id: "pay-flow",
  title: "Place then pay",
  events: [
    event("o-1", "OrderPlaced"),
    event("pay-1", "PaymentCaptured", ["o-1"]),
    event("note-1", "CustomerNotified", ["o-1"]),
  ],
};

export function statedInvariant(id: string, rule: Invariant["rule"]): Invariant {
  return {
    id,
    rule,
    statement: `Invariant ${id} holds.`,
    origin: "stated",
    confidence: 1,
    evidence: [],
  };
}

export const chargeOnceInvariant = statedInvariant("charge-once", {
  type: "effect-once",
  effectKind: "charge",
});

export const emailOnceInvariant = statedInvariant("email-once", {
  type: "effect-once",
  effectKind: "email",
});

export const noResurrectionInvariant = statedInvariant("no-resurrect", {
  type: "terminal-state",
  entityKind: "order",
  state: "cancelled",
});

/** Inferred from one kind of evidence only, so not trusted. */
export function guessedInvariant(id: string, rule: Invariant["rule"]): Invariant {
  return {
    id,
    rule,
    statement: `Invariant ${id} probably holds.`,
    origin: "inferred",
    confidence: 0.4,
    evidence: [{ kind: "guard", detail: "a guard suggests it" }],
  };
}

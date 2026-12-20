import { SimulatedCrash } from "../../src/model/types.ts";
import type {
  DeliverOptions,
  DomainEvent,
  Effect,
  Entity,
  Invariant,
  Scenario,
  TargetAdapter,
  World,
} from "../../src/model/types.ts";
import { createApp } from "./src/app.ts";
import type { App } from "./src/app.ts";
import { deriveEvent } from "./src/bus.ts";
import type { AppEvent, EventMap, EventType } from "./src/bus.ts";
import type { GatewayCall } from "./src/gateways.ts";

type Meta = {
  readonly id: string;
  readonly source: string;
  readonly correlationId: string;
  readonly at: number;
  readonly causes?: readonly AppEvent[];
};

function incoming<K extends EventType>(
  type: K,
  payload: EventMap[K],
  meta: Meta,
): AppEvent<EventMap[K]> {
  return {
    id: meta.id,
    type,
    source: meta.source,
    correlationId: meta.correlationId,
    causationIds: (meta.causes ?? []).map((cause) => cause.id),
    occurredAt: meta.at,
    payload,
  };
}

function orderFlow(n: number, amount: number) {
  const orderId = `o-${n}`;
  const meta = (name: string, source: string, at: number, causes?: readonly AppEvent[]): Meta => ({
    id: `evt-${orderId}-${name}`,
    source,
    correlationId: orderId,
    at,
    causes,
  });
  const created = incoming("order.created", { orderId, customerId: `c-${n}`, amount }, meta("created", "web", n * 1000));
  const captured = deriveEvent("payment.captured", { orderId }, created);
  const requested = deriveEvent("shipment.requested", { orderId }, captured);
  const delivered = incoming("shipment.delivered", { orderId }, meta("delivered", "courier", n * 1000 + 500, [requested]));
  const cancelled = incoming("order.cancelled", { orderId }, meta("cancelled", "web", n * 1000 + 300, [created]));
  return { orderId, meta, created, captured, requested, delivered, cancelled };
}

function subscriptionFlow(n: number) {
  const subscriptionId = `s-${n}`;
  const meta = (name: string, source: string, at: number, causes?: readonly AppEvent[]): Meta => ({
    id: `evt-${subscriptionId}-${name}`,
    source,
    correlationId: subscriptionId,
    at,
    causes,
  });
  const started = incoming(
    "subscription.started",
    { subscriptionId, customerId: `c-${n}`, plan: "monthly" },
    meta("started", "web", n * 1000),
  );
  const renewed = incoming("subscription.renewed", { subscriptionId }, meta("renewed", "billing", n * 1000 + 400, [started]));
  const cancelled = incoming("subscription.cancelled", { subscriptionId }, meta("cancelled", "web", n * 1000 + 800, [started]));
  return { started, renewed, cancelled };
}

function deliveredOrderScenario(): Scenario {
  const flow = orderFlow(1, 4200);
  return {
    id: "order-delivered",
    title: "A customer orders, pays and receives the parcel",
    events: [flow.created, flow.captured, flow.requested, flow.delivered],
  };
}

function cancelledOrderScenario(): Scenario {
  const flow = orderFlow(2, 1800);
  return {
    id: "order-cancelled",
    title: "A customer cancels an order after paying",
    events: [flow.created, flow.captured, flow.requested, flow.cancelled],
  };
}

function refundScenario(): Scenario {
  const flow = orderFlow(3, 9900);
  const requested = incoming(
    "refund.requested",
    { refundId: "r-3", orderId: flow.orderId, amount: 9900 },
    flow.meta("refund-requested", "support", 3000 + 900, [flow.delivered]),
  );
  const completed = deriveEvent("refund.completed", { refundId: "r-3", orderId: flow.orderId }, requested);
  return {
    id: "order-refunded",
    title: "A delivered order is refunded after a support request",
    events: [flow.created, flow.captured, flow.requested, flow.delivered, requested, completed],
  };
}

function renewedSubscriptionScenario(): Scenario {
  const flow = subscriptionFlow(4);
  return {
    id: "subscription-renewed-then-cancelled",
    title: "A subscriber renews once and then cancels",
    events: [flow.started, flow.renewed, flow.cancelled],
  };
}

function cancelledSubscriptionScenario(): Scenario {
  const flow = subscriptionFlow(5);
  return {
    id: "subscription-cancelled",
    title: "A subscriber cancels before the first renewal",
    events: [flow.started, flow.cancelled],
  };
}

const scenarios: readonly Scenario[] = [
  deliveredOrderScenario(),
  cancelledOrderScenario(),
  refundScenario(),
  renewedSubscriptionScenario(),
  cancelledSubscriptionScenario(),
];

const refundOncePerOrder: Invariant = {
  id: "refund-once-per-order",
  rule: { type: "effect-once", effectKind: "payment.refund" },
  statement: "A refund for an order is sent to the payment gateway only once.",
  origin: "stated",
  confidence: 1,
  evidence: [
    { kind: "stated", detail: "Declared by the storefront team: customers are never refunded twice." },
  ],
};

function toEntity(kind: string, row: { id: string; status: string }): Entity {
  const fields = Object.fromEntries(
    Object.entries(row).filter(([name]) => name !== "id" && name !== "status"),
  );
  return { kind, id: row.id, state: row.status, fields };
}

function collectEntities(app: App): Entity[] {
  const { store } = app;
  const entities = [
    ...store.orders.all().map((row) => toEntity("order", row)),
    ...store.payments.all().map((row) => toEntity("payment", row)),
    ...store.refunds.all().map((row) => toEntity("refund", row)),
    ...store.shipments.all().map((row) => toEntity("shipment", row)),
    ...store.subscriptions.all().map((row) => toEntity("subscription", row)),
  ];
  return entities.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/**
 * Calls `afterRecorded` each time the gateways record a call, from inside the recorder and after
 * the call is on the record. The gateways only expose their call list, so this wraps its `push`.
 */
function watchRecorder(calls: readonly GatewayCall[], afterRecorded: () => void): void {
  const list = calls as GatewayCall[];
  const push = list.push.bind(list);
  list.push = (...items: GatewayCall[]): number => {
    const length = push(...items);
    afterRecorded();
    return length;
  };
}

function createWorld(): World {
  const app = createApp();
  const effects: Effect[] = [];
  let seen = 0;
  /** Outside effects left before the handler in flight is stopped, when it is to be stopped. */
  let effectsLeft: number | undefined;

  watchRecorder(app.gateways.calls, () => {
    if (effectsLeft === undefined) return;
    effectsLeft -= 1;
    if (effectsLeft > 0) return;
    effectsLeft = undefined;
    throw new SimulatedCrash();
  });

  function collectEffects(eventId: string): void {
    for (const call of app.gateways.calls.slice(seen)) {
      effects.push({ kind: call.kind, key: call.key, eventId });
    }
    seen = app.gateways.calls.length;
  }

  return {
    async deliver(event: DomainEvent, options?: DeliverOptions): Promise<readonly DomainEvent[]> {
      const crashAfter = options?.crashAfterEffect;
      effectsLeft = crashAfter !== undefined && crashAfter > 0 ? crashAfter : undefined;
      try {
        return await app.bus.dispatch(event);
      } finally {
        effectsLeft = undefined;
        collectEffects(event.id);
      }
    },
    snapshot: () => ({ entities: collectEntities(app), effects: [...effects] }),
  };
}

const adapter: TargetAdapter = {
  name: "storefront",
  createWorld,
  scenarios,
  statedInvariants: [refundOncePerOrder],
};

export default adapter;

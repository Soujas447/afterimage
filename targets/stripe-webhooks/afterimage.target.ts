import type { DomainEvent, Entity, Invariant, Scenario, TargetAdapter, World } from "../../src/model/types.ts";
import { BillingWorld } from "./afterimage.fakes.ts";
import type { Row } from "./afterimage.fakes.ts";

const DAY = 86_400;

/** Stripe events in the order they happened at Stripe. Each follows from the one before. */
function happenings(id: string, title: string, steps: readonly (readonly [type: string, object: Row])[]): Scenario {
  const events = steps.map(([type, object], index): DomainEvent => ({
    id: `evt-${id}-${index}`,
    type,
    source: "stripe",
    correlationId: id,
    causationIds: index === 0 ? [] : [`evt-${id}-${index - 1}`],
    occurredAt: index * 1000,
    payload: { ...object },
  }));
  return { id, title, events };
}

const plan: Row = { id: "prod_1", active: true, name: "Team plan", description: null, images: [], metadata: {} };
const renamed: Row = { ...plan, name: "Team plan (old)" };
const price: Row = {
  id: "price_1", product: "prod_1", active: true, currency: "usd", type: "recurring", unit_amount: 1200,
  recurring: { interval: "month", interval_count: 1 },
};
const archived: Row = { ...price, active: false };

function subscription(status: string): Row {
  const ended = status === "canceled" ? 20 * DAY : null;
  return {
    id: "sub_1", customer: "cus_1", status, metadata: {}, quantity: 1, items: { data: [{ price: { id: "price_1" } }] },
    cancel_at_period_end: false, cancel_at: null, canceled_at: ended, ended_at: ended, created: 0,
    current_period_start: 0, current_period_end: 30 * DAY, trial_start: null, trial_end: null, default_payment_method: null,
  };
}

const scenarios: readonly Scenario[] = [
  happenings("product-withdrawn", "A product is created, renamed and deleted", [
    ["product.created", plan], ["product.updated", renamed], ["product.deleted", renamed],
  ]),
  happenings("price-withdrawn", "A price is created, archived and deleted", [
    ["product.created", plan], ["price.created", price], ["price.updated", archived], ["price.deleted", archived],
  ]),
  happenings("subscription-canceled", "A customer subscribes, falls behind and cancels", [
    ["product.created", plan],
    ["price.created", price],
    ["customer.subscription.created", subscription("active")],
    ["customer.subscription.updated", subscription("past_due")],
    ["customer.subscription.deleted", subscription("canceled")],
  ]),
];

/** These rules come from the adapter, not from the project, and their evidence says so wherever it is shown. */
function neverReturns(entityKind: string, state: string): Invariant {
  return {
    id: `final:${entityKind}:${state}`,
    rule: { type: "terminal-state", entityKind, state },
    statement: `Once a ${entityKind} is ${state} it never comes back in the database.`,
    origin: "stated",
    confidence: 1,
    evidence: [{ kind: "stated", detail: "Stated by AFTERIMAGE's adapter, not by the project's authors. Stripe does not promise to deliver events in order." }],
  };
}

function catalogue(world: BillingWorld, kind: string, table: "products" | "prices"): Entity[] {
  const present = world.rows(table).map(({ id, active, ...fields }): Entity => ({ kind, id, state: active === true ? "active" : "archived", fields }));
  return [...present, ...world.deleted(table).map((id): Entity => ({ kind, id, state: "deleted", fields: {} }))];
}

function createWorld(): World {
  const world = new BillingWorld();
  return {
    async deliver(event) {
      await world.deliver(event.type, { ...event.payload, id: String(event.payload["id"]) }, event.occurredAt);
      return [];
    },
    snapshot: () => ({
      entities: [
        ...catalogue(world, "product", "products"),
        ...catalogue(world, "price", "prices"),
        ...world.rows("subscriptions").map(({ id, status, ...fields }): Entity => ({ kind: "subscription", id, state: String(status), fields })),
      ],
      effects: [],
    }),
  };
}

const adapter: TargetAdapter = {
  name: "stripe-webhooks",
  createWorld,
  scenarios,
  statedInvariants: [neverReturns("product", "deleted"), neverReturns("price", "deleted"), neverReturns("subscription", "canceled")],
};

export default adapter;

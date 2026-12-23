import type { DomainEvent, Entity, Invariant, Scenario, TargetAdapter, World } from "../../src/model/types.ts";
import { StripeSyncWorld } from "./afterimage.fakes.ts";

const DAY = 86_400;
const product = (name: string, active = true, updated = 0) => ({ id: "prod_1", object: "product", active, name, updated });
const price = (active: boolean) => ({ id: "price_1", object: "price", product: "prod_1", active, currency: "usd", type: "recurring", unit_amount: 1200, recurring: { interval: "month" } });
const subscription = (status: string) => ({ id: "sub_1", object: "subscription", status, items: { object: "list", data: [{ id: "si_1", object: "subscription_item", price: "price_1", quantity: 1 }] }, created: 0, current_period_start: 0, current_period_end: 30 * DAY });
function flow(id: string, title: string, steps: readonly { type: string; object: Record<string, unknown> }[]): Scenario {
  return { id, title, events: steps.map(({ type, object }, index): DomainEvent => ({ id: `evt-${id}-${index}`, type, source: "stripe", correlationId: id, causationIds: index ? [`evt-${id}-${index - 1}`] : [], occurredAt: index * 1000, payload: object })) };
}
const scenarios: readonly Scenario[] = [
  flow("product", "A product is created, renamed and deleted", [{ type: "product.created", object: product("Team", true, 0) }, { type: "product.updated", object: product("Team renamed", true, 1) }, { type: "product.deleted", object: { ...product("Team renamed", false, 2), deleted: true } }]),
  flow("price", "A price is created, archived and deleted", [{ type: "product.created", object: product("Team") }, { type: "price.created", object: price(true) }, { type: "price.updated", object: price(false) }, { type: "price.deleted", object: { ...price(false), deleted: true } }]),
  flow("subscription", "A customer subscribes, falls behind and cancels", [{ type: "product.created", object: product("Team") }, { type: "price.created", object: price(true) }, { type: "customer.subscription.created", object: subscription("active") }, { type: "customer.subscription.updated", object: subscription("past_due") }, { type: "customer.subscription.deleted", object: subscription("canceled") }]),
];
const ADAPTER = "Stated by AFTERIMAGE's adapter, not by the project's authors. Stripe does not promise to deliver events in order.";
const THEIRS = " The engine's own comment in deleteMany says: “deletion is terminal — once an object is deleted it cannot be undeleted.”";
function rule(kind: string, state: string): Invariant {
  const detail = state === "deleted" ? ADAPTER + THEIRS : ADAPTER;
  return { id: `final:${kind}:${state}`, rule: { type: "terminal-state", entityKind: kind, state }, statement: `Once a ${kind} is ${state} it never comes back in the database.`, origin: "stated", confidence: 1, evidence: [{ kind: "stated", detail }] };
}
function stateOf(table: string, raw: Record<string, unknown>): string {
  if (table === "subscription") return String(raw["status"] ?? "");
  return raw["active"] === false ? "archived" : "active";
}
function createWorld(): World {
  const world = new StripeSyncWorld(`afterimage_${++schemaNumber}`);
  return {
    async deliver(event) {
      const object = event.payload;
      const stripeEvent = { id: event.id, type: event.type, created: event.occurredAt / 1000, account: "acct_1", data: { object } };
      await world.prepare();
      await world.deliver(stripeEvent);
      return [];
    },
    snapshot: () => ({ entities: ["product", "price", "subscription", "subscription_item"].flatMap((table): Entity[] => {
      const rows = world.rows(table).map((row) => {
        const raw = row["_raw_data"] as Record<string, unknown>;
        return { kind: table, id: String(row["id"]), state: stateOf(table, raw), fields: raw };
      });
      const present = new Set(rows.map((row) => row.id));
      return [...rows, ...world.deleted(table).filter((id) => !present.has(id)).map((id): Entity => ({ kind: table, id, state: "deleted", fields: {} }))];
    }), effects: [] }),
  };
}
let schemaNumber = 0;
const adapter: TargetAdapter = { name: "stripe-sync-engine", createWorld, scenarios, statedInvariants: [rule("product", "deleted"), rule("price", "deleted"), rule("subscription", "canceled")] };
export default adapter;

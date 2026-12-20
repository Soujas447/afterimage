import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "../afterimage.target.ts";
import { createApp } from "./app.ts";
import type { AppEvent } from "./bus.ts";

function event(id: string, type: string, payload: Record<string, unknown>): AppEvent {
  return { id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload };
}

/** Delivers an event and everything the handlers emit, in order. */
async function settle(app: ReturnType<typeof createApp>, first: AppEvent): Promise<void> {
  const queue = [first];
  for (let next = queue.shift(); next; next = queue.shift()) {
    queue.push(...(await app.bus.dispatch(next)));
  }
}

async function placeOrder(app: ReturnType<typeof createApp>, orderId: string): Promise<void> {
  await settle(app, event(`created-${orderId}`, "order.created", { orderId, customerId: "c-1", amount: 2500 }));
}

function mailCount(app: ReturnType<typeof createApp>, key: string, template: string): number {
  return app.gateways.calls.filter(
    (call) => call.kind === "mail.send" && call.key === key && call.detail === template,
  ).length;
}

test("a new order is charged, paid and handed to the courier", async () => {
  const app = createApp();
  await placeOrder(app, "o-1");
  assert.equal(app.store.orders.get("o-1")?.status, "shipped");
  assert.equal(app.store.payments.get("o-1")?.status, "captured");
  assert.equal(app.store.shipments.get("shp-o-1")?.status, "booked");
  assert.deepEqual(
    app.gateways.calls.filter((call) => call.kind !== "mail.send").map((call) => call.kind),
    ["payment.charge", "courier.book"],
  );
});

test("a delivered parcel completes the order", async () => {
  const app = createApp();
  await placeOrder(app, "o-1");
  await settle(app, event("delivered-o-1", "shipment.delivered", { orderId: "o-1" }));
  assert.equal(app.store.orders.get("o-1")?.status, "delivered");
  assert.equal(app.store.shipments.get("shp-o-1")?.status, "delivered");
  assert.equal(mailCount(app, "o-1", "order-delivered"), 1);
});

test("a cancelled order stays cancelled when it is cancelled twice", async () => {
  const app = createApp();
  await placeOrder(app, "o-1");
  await settle(app, event("cancel-1", "order.cancelled", { orderId: "o-1" }));
  await settle(app, event("cancel-2", "order.cancelled", { orderId: "o-1" }));
  assert.equal(app.store.orders.get("o-1")?.status, "cancelled");
  assert.equal(mailCount(app, "o-1", "order-cancelled"), 1);
});

test("a delivered order cannot be cancelled", async () => {
  const app = createApp();
  await placeOrder(app, "o-1");
  await settle(app, event("delivered-o-1", "shipment.delivered", { orderId: "o-1" }));
  await settle(app, event("cancel-1", "order.cancelled", { orderId: "o-1" }));
  assert.equal(app.store.orders.get("o-1")?.status, "delivered");
});

test("a refund request refunds the payment once and completes", async () => {
  const app = createApp();
  await placeOrder(app, "o-1");
  await settle(app, event("refund-1", "refund.requested", { refundId: "r-1", orderId: "o-1", amount: 2500 }));
  assert.equal(app.store.refunds.get("r-1")?.status, "completed");
  assert.equal(app.store.payments.get("o-1")?.status, "refunded");
  assert.equal(app.gateways.calls.filter((call) => call.kind === "payment.refund").length, 1);
});

test("a subscription can be started, renewed and cancelled", async () => {
  const app = createApp();
  const payload = { subscriptionId: "s-1", customerId: "c-1", plan: "monthly" };
  await settle(app, event("start-1", "subscription.started", payload));
  await settle(app, event("renew-1", "subscription.renewed", { subscriptionId: "s-1" }));
  assert.equal(app.store.subscriptions.get("s-1")?.renewals, 1);
  await settle(app, event("cancel-1", "subscription.cancelled", { subscriptionId: "s-1" }));
  assert.equal(app.store.subscriptions.get("s-1")?.status, "cancelled");
});

test("every scenario replays in order without a handler error", async () => {
  for (const scenario of adapter.scenarios) {
    const world = adapter.createWorld();
    for (const next of scenario.events) {
      await world.deliver(next);
    }
    assert.ok(world.snapshot().entities.length > 0, scenario.id);
  }
});

test("scenario events carry the ids the handlers derive", async () => {
  for (const scenario of adapter.scenarios) {
    const world = adapter.createWorld();
    const known = new Set(scenario.events.map((next) => next.id));
    for (const next of scenario.events) {
      for (const emitted of await world.deliver(next)) {
        assert.ok(known.has(emitted.id), `${scenario.id}: ${emitted.id}`);
      }
    }
  }
});

test("the adapter reports gateway calls as effects", async () => {
  const world = adapter.createWorld();
  const refunded = adapter.scenarios.find((scenario) => scenario.id === "order-refunded");
  assert.ok(refunded);
  for (const next of refunded.events) {
    await world.deliver(next);
  }
  const kinds = new Set(world.snapshot().effects.map((effect) => effect.kind));
  assert.deepEqual([...kinds].sort(), ["courier.book", "mail.send", "payment.charge", "payment.refund"]);
  assert.equal(adapter.statedInvariants.length, 1);
});

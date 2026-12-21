import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../app.ts";
import type { AppEvent } from "../bus.ts";

function event(id: string, type: string, payload: Record<string, unknown>): AppEvent {
  return { id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload };
}

async function settle(app: ReturnType<typeof createApp>, first: AppEvent): Promise<void> {
  const queue = [first];
  for (let next = queue.shift(); next; next = queue.shift()) {
    queue.push(...(await app.bus.dispatch(next)));
  }
}

test("a repeated payment capture cannot change a delivered order", async () => {
  const app = createApp();
  const captured = event("evt-o-1-created:payment.captured", "payment.captured", { orderId: "o-1" });
  await settle(app, event("evt-o-1-created", "order.created", { orderId: "o-1", customerId: "c-1", amount: 2500 }));
  await settle(app, event("evt-o-1-delivered", "shipment.delivered", { orderId: "o-1" }));

  await settle(app, captured);

  assert.equal(app.store.orders.get("o-1")?.status, "delivered");
  assert.equal(app.store.shipments.get("shp-o-1")?.status, "delivered");
});

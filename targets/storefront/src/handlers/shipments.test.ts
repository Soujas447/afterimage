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

test("a repeated shipment request cannot reopen a delivered shipment", async () => {
  const app = createApp();
  await settle(app, event("created", "order.created", { orderId: "o-1", customerId: "c-1", amount: 2500 }));
  await settle(app, event("delivered", "shipment.delivered", { orderId: "o-1" }));
  const delivered = app.store.shipments.get("shp-o-1");

  await settle(app, event("repeat-request", "shipment.requested", { orderId: "o-1" }));

  assert.deepEqual(app.store.shipments.get("shp-o-1"), delivered);
  assert.equal(app.store.orders.get("o-1")?.status, "delivered");
});

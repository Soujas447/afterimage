import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../app.ts";
import type { AppEvent } from "../bus.ts";

function event(id: string, type: string, payload: Record<string, unknown>): AppEvent {
  return { id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload };
}

test("payment capture cannot move a cancelled order or request shipment", async () => {
  const app = createApp();
  app.store.orders.save({ id: "o-cancelled", customerId: "c-1", amount: 2500, status: "cancelled" });

  const emitted = await app.bus.dispatch(event("capture-o-cancelled", "payment.captured", { orderId: "o-cancelled" }));

  assert.equal(app.store.orders.get("o-cancelled")?.status, "cancelled");
  assert.deepEqual(emitted, []);
  assert.equal(app.store.shipments.get("shp-o-cancelled"), undefined);
});

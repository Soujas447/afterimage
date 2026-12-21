import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../app.ts";
import type { AppEvent } from "../bus.ts";

function event(id: string, type: string, payload: Record<string, unknown>): AppEvent {
  return { id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload };
}

test("a late payment capture cannot move a cancelled order", async () => {
  const app = createApp();
  app.store.orders.save({ id: "o-1", customerId: "c-1", amount: 2500, status: "cancelled" });

  const emitted = await app.bus.dispatch(event("capture-o-1", "payment.captured", { orderId: "o-1" }));

  assert.equal(app.store.orders.get("o-1")?.status, "cancelled");
  assert.deepEqual(emitted, []);
});

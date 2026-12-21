import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../app.ts";
import type { AppEvent } from "../bus.ts";

function event(id: string, type: string, payload: Record<string, unknown>): AppEvent {
  return { id, type, source: "test", correlationId: "o-1", causationIds: [], occurredAt: 0, payload };
}

async function settle(app: ReturnType<typeof createApp>, first: AppEvent): Promise<void> {
  const queue = [first];
  for (let next = queue.shift(); next; next = queue.shift()) {
    queue.push(...(await app.bus.dispatch(next)));
  }
}

test("a late payment capture cannot move a cancelled order", async () => {
  const app = createApp();
  await settle(app, event("created", "order.created", { orderId: "o-1", customerId: "c-1", amount: 2500 }));
  await settle(app, event("cancelled", "order.cancelled", { orderId: "o-1" }));
  const shipmentCount = app.gateways.calls.filter((call) => call.kind === "courier.book").length;

  await settle(app, event("late-capture", "payment.captured", { orderId: "o-1" }));

  assert.equal(app.store.orders.get("o-1")?.status, "cancelled");
  assert.equal(app.gateways.calls.filter((call) => call.kind === "courier.book").length, shipmentCount);
});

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

test("a delivered refund request cannot refund its order a second time", async () => {
  const app = createApp();
  await settle(app, event("created", "order.created", { orderId: "o-1", customerId: "c-1", amount: 2500 }));
  const request = event("refund-requested", "refund.requested", { refundId: "r-1", orderId: "o-1", amount: 2500 });
  await settle(app, request);
  await settle(app, request);

  assert.equal(app.store.refunds.get("r-1")?.status, "completed");
  assert.equal(app.store.payments.get("o-1")?.status, "refunded");
  assert.equal(app.gateways.calls.filter((call) => call.kind === "payment.refund" && call.key === "o-1").length, 1);
});

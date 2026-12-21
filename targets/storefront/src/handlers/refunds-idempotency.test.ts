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

test("a repeated pending refund request completes without sending a second gateway refund", async () => {
  const app = createApp();
  await settle(app, event("created-o-1", "order.created", { orderId: "o-1", customerId: "c-1", amount: 2500 }));
  const requested = event("refund-1", "refund.requested", { refundId: "r-1", orderId: "o-1", amount: 2500 });

  const firstDelivery = await app.bus.dispatch(requested);
  assert.equal(firstDelivery.length, 1);
  const replay = await app.bus.dispatch(requested);
  assert.equal(replay.length, 1);
  await settle(app, replay[0]!);

  assert.equal(app.gateways.calls.filter((call) => call.kind === "payment.refund" && call.key === "o-1").length, 1);
  assert.equal(app.store.refunds.get("r-1")?.status, "completed");
});

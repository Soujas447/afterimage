import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../app.ts";

const event = (id: string, type: string, payload: Record<string, unknown>) => ({
  id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload,
});

test("distinct refund requests for one order send only one gateway refund", async () => {
  const app = createApp();
  await app.bus.dispatch(event("order", "order.created", { orderId: "o", customerId: "c", amount: 10 }));
  await app.bus.dispatch(event("refund-a", "refund.requested", { refundId: "r-a", orderId: "o", amount: 10 }));
  await app.bus.dispatch(event("refund-b", "refund.requested", { refundId: "r-b", orderId: "o", amount: 10 }));
  assert.equal(app.gateways.calls.filter((call) => call.kind === "payment.refund" && call.key === "o").length, 1);
});

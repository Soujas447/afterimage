import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a payout approval redelivery does not transfer again after a crash", () => {
  const app = startApp();
  send(app, "payout.requested", { payoutId: "p-1", amount: 900 });
  app.afterCall = () => { throw new Error("simulated crash"); };
  assert.throws(() => send(app, "payout.approved", { payoutId: "p-1" }, "approval-1"), /simulated crash/);
  assert.equal(app.store.payouts.get("p-1")?.status, "sent");

  app.afterCall = undefined;
  send(app, "payout.approved", { payoutId: "p-1" }, "approval-1");
  send(app, "payout.settled", { payoutId: "p-1" });

  assert.equal(callsTo(app, "bank.transfer"), 1);
  assert.equal(app.store.payouts.get("p-1")?.status, "settled");
});

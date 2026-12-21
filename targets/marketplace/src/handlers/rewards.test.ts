import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a redelivered reward event does not issue its voucher again after a crash", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 25 });
  app.afterCall = () => { throw new Error("simulated crash after outside effect"); };

  assert.throws(() => send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1"));
  app.afterCall = undefined;
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1");

  assert.equal(callsTo(app, "voucher.issue"), 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a redelivered reward-unlocked event issues its voucher only once after a crash", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 25 });
  app.afterCall = () => { throw new Error("simulated crash after outside effect"); };
  assert.throws(() => send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1"));
  app.afterCall = undefined;

  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1");
  assert.equal(callsTo(app, "voucher.issue"), 1);
});

test("a different reward-unlocked event can still issue a voucher", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 25 });
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-1");
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-2" }, "reward-2");
  assert.equal(callsTo(app, "voucher.issue"), 2);
});

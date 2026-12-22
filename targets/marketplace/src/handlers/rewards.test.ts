import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a reward voucher is issued once when an unlocked event is redelivered", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "p-1", points: 25 });
  let crash = true;
  app.afterCall = () => {
    if (!crash) return;
    crash = false;
    throw new Error("simulated crash after outside effect");
  };
  assert.throws(() => send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1"));
  app.afterCall = undefined;
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-unlocked-1");
  assert.equal(callsTo(app, "voucher.issue"), 1);
});

test("distinct unlock events do not issue the same reward voucher twice", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "p-1", points: 25 });
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "unlock-1");
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "unlock-2");
  assert.equal(callsTo(app, "voucher.issue"), 1);
});

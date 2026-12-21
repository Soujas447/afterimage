import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a reward voucher is not reissued after an outside-effect crash", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 25 });
  app.afterCall = () => {
    throw new Error("simulated crash after outside effect");
  };

  assert.throws(() => send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-1"));
  app.afterCall = undefined;
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, "reward-1");

  assert.equal(callsTo(app, "voucher.issue"), 1);
});

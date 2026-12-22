import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a sale redelivery does not charge again after the charge succeeds but acknowledgement fails", () => {
  const app = startApp();
  let crash = true;
  app.afterCall = () => {
    if (!crash) return;
    crash = false;
    throw new Error("simulated crash after outside effect");
  };
  assert.throws(() => send(app, "sale.created", { auctionId: "a-1", bidder: "ann", amount: 40 }, "sale-1"), /simulated crash/);

  app.afterCall = undefined;
  send(app, "sale.created", { auctionId: "a-1", bidder: "ann", amount: 40 }, "sale-1");

  assert.equal(callsTo(app, "card.charge"), 1);
});

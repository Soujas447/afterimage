import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a sale redelivery after a charge failure does not charge the auction twice", () => {
  const app = startApp();
  send(app, "auction.opened", { auctionId: "a-1", reserve: 10 });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "ann", amount: 40 });
  app.afterCall = () => { throw new Error("simulated crash after charge"); };
  assert.throws(() => send(app, "auction.closed", { auctionId: "a-1" }, "auction-sold-3"), /simulated crash/);

  app.afterCall = undefined;
  send(app, "sale.created", { auctionId: "a-1", bidder: "ann", amount: 40 }, "auction-sold-3:sale.created");
  assert.equal(callsTo(app, "card.charge"), 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a bid cannot reopen a closed auction", () => {
  const app = startApp();
  send(app, "auction.opened", { auctionId: "a-1", reserve: 10 });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "ann", amount: 40 });
  send(app, "auction.closed", { auctionId: "a-1" });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "bob", amount: 50 });

  assert.equal(app.store.auctions.get("a-1")?.status, "closed");
  assert.equal(app.store.auctions.get("a-1")?.highest, 40);
  assert.equal(app.store.auctions.get("a-1")?.leader, "ann");
  assert.equal(callsTo(app, "card.charge"), 1);
});

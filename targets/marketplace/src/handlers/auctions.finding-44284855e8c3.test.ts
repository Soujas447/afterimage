import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a bid cannot move a closed auction back to bidding", () => {
  const app = startApp();
  send(app, "auction.opened", { auctionId: "a-1", reserve: 10 });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "ann", amount: 40 });
  send(app, "auction.closed", { auctionId: "a-1" });

  send(app, "bid.placed", { auctionId: "a-1", bidder: "bob", amount: 50 });

  assert.deepEqual(app.store.auctions.get("a-1"), {
    id: "a-1",
    highest: 40,
    leader: "ann",
    status: "closed",
  });
});

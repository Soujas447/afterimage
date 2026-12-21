import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a delayed gift-card activation cannot move a redeemed card out of its terminal state", () => {
  const app = startApp();
  send(app, "gift-card.purchased", { giftCardId: "g-1", amount: 20 });
  send(app, "gift-card.redeemed", { giftCardId: "g-1" });
  send(app, "gift-card.activated", { giftCardId: "g-1" });

  assert.equal(app.store.giftCards.get("g-1")?.status, "redeemed");
});

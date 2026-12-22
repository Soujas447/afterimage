import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a delayed activation cannot change a redeemed gift card", () => {
  const app = startApp();
  send(app, "gift-card.purchased", { giftCardId: "g-1", amount: 20 }, "gift-card-redeemed-0");
  send(app, "gift-card.redeemed", { giftCardId: "g-1" }, "gift-card-redeemed-2");
  send(app, "gift-card.activated", { giftCardId: "g-1" }, "gift-card-redeemed-1");

  assert.equal(app.store.giftCards.get("g-1")?.status, "redeemed");
});

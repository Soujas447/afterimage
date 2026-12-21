import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "../afterimage.target.ts";
import { callsTo, send, startApp } from "./testing.ts";

test("a paid booking is confirmed and an unpaid one expires", () => {
  const app = startApp();
  for (const bookingId of ["b-1", "b-2"]) send(app, "booking.requested", { bookingId, listingId: "l-1" });
  send(app, "booking.paid", { bookingId: "b-1" });
  send(app, "booking.expired", { bookingId: "b-2" });
  assert.deepEqual(app.store.bookings.list().map((row) => row.status), ["confirmed", "expired"]);
});

test("a paid invoice cannot be voided", () => {
  const app = startApp();
  send(app, "invoice.issued", { invoiceId: "i-1", amount: 500 });
  send(app, "invoice.paid", { invoiceId: "i-1" });
  send(app, "invoice.voided", { invoiceId: "i-1" });
  assert.equal(app.store.invoices.get("i-1")?.status, "paid");
});

test("an approved payout is transferred once and settles", () => {
  const app = startApp();
  send(app, "payout.requested", { payoutId: "p-1", amount: 900 });
  send(app, "payout.approved", { payoutId: "p-1" });
  send(app, "payout.settled", { payoutId: "p-1" });
  assert.equal(callsTo(app, "bank.transfer"), 1);
  assert.equal(app.store.payouts.get("p-1")?.status, "settled");
});

test("the highest bidder wins the auction and is charged", () => {
  const app = startApp();
  send(app, "auction.opened", { auctionId: "a-1", reserve: 10 });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "ann", amount: 40 });
  send(app, "bid.placed", { auctionId: "a-1", bidder: "bob", amount: 30 });
  send(app, "auction.closed", { auctionId: "a-1" });
  assert.equal(app.store.auctions.get("a-1")?.leader, "ann");
  assert.equal(callsTo(app, "card.charge"), 1);
});

test("a purchase earns points and unlocks a voucher", () => {
  const app = startApp();
  send(app, "purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 25 });
  send(app, "reward.unlocked", { accountId: "c-1", rewardId: "w-1" });
  assert.equal(app.store.accounts.get("c-1")?.points, 25);
  assert.equal(callsTo(app, "voucher.issue"), 1);
});

test("a returned item is refunded once it is received", () => {
  const app = startApp();
  send(app, "return.requested", { returnId: "r-1", amount: 70 });
  assert.equal(callsTo(app, "card.refund"), 0);
  send(app, "return.received", { returnId: "r-1" });
  assert.equal(callsTo(app, "card.refund"), 1);
});

test("a dispute, a verification, a gift card and a parcel reach their last state", () => {
  const app = startApp();
  send(app, "dispute.opened", { disputeId: "d-1" });
  send(app, "dispute.evidence-added", { disputeId: "d-1" });
  send(app, "dispute.resolved", { disputeId: "d-1", outcome: "refund" });
  send(app, "verification.started", { verificationId: "v-1" });
  send(app, "verification.approved", { verificationId: "v-1" });
  send(app, "gift-card.purchased", { giftCardId: "g-1", amount: 20 });
  send(app, "gift-card.activated", { giftCardId: "g-1" });
  send(app, "gift-card.redeemed", { giftCardId: "g-1" });
  send(app, "parcel.dispatched", { parcelId: "x-1" });
  send(app, "parcel.scanned", { parcelId: "x-1", depot: "north" });
  send(app, "parcel.delivered", { parcelId: "x-1" });
  assert.equal(app.store.disputes.get("d-1")?.outcome, "refund");
  assert.equal(app.store.verifications.get("v-1")?.status, "approved");
  assert.equal(app.store.giftCards.get("g-1")?.status, "redeemed");
  assert.equal(app.store.parcels.get("x-1")?.status, "delivered");
});

test("every scenario runs in order and its events are the ones the handlers emit", async () => {
  for (const scenario of adapter.scenarios) {
    const world = adapter.createWorld();
    const known = new Set(scenario.events.map((event) => event.id));
    for (const event of scenario.events) {
      for (const emitted of await world.deliver(event)) assert.ok(known.has(emitted.id), emitted.id);
    }
    assert.ok(world.snapshot().entities.length > 0, scenario.id);
  }
});

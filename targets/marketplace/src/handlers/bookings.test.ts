import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a paid event cannot move a terminal booking or send confirmation mail", () => {
  const app = startApp();
  send(app, "booking.requested", { bookingId: "b-expired", listingId: "l-1" });
  send(app, "booking.expired", { bookingId: "b-expired" });
  send(app, "booking.paid", { bookingId: "b-expired" });

  send(app, "booking.requested", { bookingId: "b-cancelled", listingId: "l-1" });
  send(app, "booking.cancelled", { bookingId: "b-cancelled" });
  send(app, "booking.paid", { bookingId: "b-cancelled" });

  assert.equal(app.store.bookings.get("b-expired")?.status, "expired");
  assert.equal(app.store.bookings.get("b-cancelled")?.status, "cancelled");
  assert.equal(callsTo(app, "mail.send"), 0);
});

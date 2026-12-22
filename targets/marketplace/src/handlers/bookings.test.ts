import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a paid event does not move an expired booking out of its terminal state", () => {
  const app = startApp();
  send(app, "booking.requested", { bookingId: "b-1", listingId: "l-1" }, "booking-requested");
  send(app, "booking.expired", { bookingId: "b-1" }, "booking-expired");

  send(app, "booking.paid", { bookingId: "b-1" }, "booking-paid");

  assert.equal(app.store.bookings.get("b-1")?.status, "expired");
  assert.equal(callsTo(app, "mail.send"), 0);
});

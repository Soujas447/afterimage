import type { Market } from "../app.ts";
import { TERMINAL_BOOKING_STATES } from "../domain.ts";

export function registerBookings({ bus, store, gateways }: Market): void {
  bus.on("booking.requested", ({ payload }) => {
    if (store.bookings.get(payload.bookingId)) return;
    store.bookings.save({ id: payload.bookingId, listingId: payload.listingId, status: "held" });
  });

  bus.on("booking.paid", ({ payload }) => {
    const booking = store.bookings.get(payload.bookingId);
    if (!booking || TERMINAL_BOOKING_STATES.includes(booking.status) || booking.status === "confirmed") return;
    booking.status = "confirmed";
    store.bookings.save(booking);
    gateways.mail.send(booking.id);
  });

  bus.on("booking.expired", ({ payload }) => {
    const booking = store.bookings.get(payload.bookingId);
    if (booking?.status !== "held") return;
    booking.status = "expired";
    store.bookings.save(booking);
  });

  bus.on("booking.cancelled", ({ payload }) => {
    const booking = store.bookings.get(payload.bookingId);
    if (!booking || TERMINAL_BOOKING_STATES.includes(booking.status)) return;
    booking.status = "cancelled";
    store.bookings.save(booking);
  });
}

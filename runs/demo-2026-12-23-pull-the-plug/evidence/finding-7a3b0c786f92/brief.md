# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once a booking reaches "expired" it never changes state. (`terminal-state:booking:expired`)

## The smallest history that shows it (scenario `booking-paid`)
If events arrive in the legal order booking.requested, booking.expired, booking.paid, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | booking.requested | booking-paid-0 | nominal #1 | acknowledged | booking b-1: (new) -> held |
| 1 | booking.expired | booking-paid-2 | nominal #1 | acknowledged | booking b-1: held -> expired |
| 2 | booking.paid | booking-paid-1 | nominal #1 | acknowledged | booking b-1: expired -> confirmed; mail.send(b-1) |

What broke:
- booking b-1 left terminal state expired for confirmed on event booking-paid-1

## Where to look first
- `src/domain.ts:12-12`

```ts
export const TERMINAL_BOOKING_STATES: readonly string[] = ["expired", "cancelled"];
```

- `src/handlers/bookings.ts:27-27`

```ts
    if (!booking || TERMINAL_BOOKING_STATES.includes(booking.status)) return;
```

- `src/handlers/bookings.ts:10-16`

```ts
  bus.on("booking.paid", ({ payload }) => {
    const booking = store.bookings.get(payload.bookingId);
    if (!booking || booking.status === "confirmed") return;
    booking.status = "confirmed";
    store.bookings.save(booking);
    gateways.mail.send(booking.id);
  });
```

- `src/handlers/bookings.ts:5-8`

```ts
  bus.on("booking.requested", ({ payload }) => {
    if (store.bookings.get(payload.bookingId)) return;
    store.bookings.save({ id: payload.bookingId, listingId: payload.listingId, status: "held" });
  });
```

- `src/handlers/bookings.ts:18-23`

```ts
  bus.on("booking.expired", ({ payload }) => {
    const booking = store.bookings.get(payload.bookingId);
    if (booking?.status !== "held") return;
    booking.status = "expired";
    store.bookings.save(booking);
  });
```

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.
- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/marketplace/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.


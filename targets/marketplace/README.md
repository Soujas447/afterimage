# Marketplace

The back office of a small marketplace: bookings, invoices, payouts, auctions, rewards, disputes, returns, seller verification, gift cards and parcel tracking. Ten domains share one event bus.

**This is a sample application with seeded ordering faults.** It is harder than `targets/storefront`: there are more domains and more kinds of fault, and some handlers are correct on purpose, so a tool that blames everything is wrong. Do not deploy it.

The scenarios and the code do not point at the faults. `src/lab/marketplace.test.ts` states what the lab must find.

## Layout
- `src/bus.ts`: the event map, the handler registry and `deriveEvent`.
- `src/store.ts`: in-memory tables that keep copies.
- `src/gateways.ts`: bank, card, carrier, voucher and mail gateways. Each call is recorded.
- `src/handlers/`: one file per domain.
- `src/testing.ts`: helpers for tests (`startApp`, `send`, `callsTo`). Use these rather than writing new ones.
- `afterimage.target.ts`: the adapter AFTERIMAGE loads.

## Running the tests
From the repository root: `node --test "targets/marketplace/**/*.test.ts"`

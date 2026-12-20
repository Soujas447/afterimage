# Storefront

A small event-driven shop service: orders, payments, shipments, refunds and subscriptions, wired together by an in-memory event bus.

**This is a sample application with seeded ordering faults.** It exists so AFTERIMAGE has something realistic to investigate. Do not deploy it.

## Layout
- `src/bus.ts`: typed handler registry (`on`, `dispatch`) and the `publish` helper.
- `src/store.ts`: in-memory repositories with `get`, `save`, `all`.
- `src/gateways.ts`: payment, courier and mail gateways that record their calls.
- `src/handlers/`: one file per domain.
- `src/app.ts`: `createApp()` wires everything together.
- `afterimage.target.ts`: the adapter AFTERIMAGE loads (`createWorld()` and ordinary scenarios).
- `src/app.test.ts`: the team's happy-path tests.

## Running the tests
From the repository root: `node --test targets/storefront/src/app.test.ts`

# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once a parcel reaches "delivered" it never changes state. (`terminal-state:parcel:delivered`)

## The smallest history that shows it (scenario `parcel-delivered`)
If events arrive in the legal order parcel.dispatched, parcel.delivered, parcel.scanned, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | parcel.dispatched | parcel-delivered-0 | nominal #1 | acknowledged | parcel x-1: (new) -> dispatched |
| 1 | parcel.delivered | parcel-delivered-2 | nominal #1 | acknowledged | parcel x-1: dispatched -> delivered |
| 2 | parcel.scanned | parcel-delivered-1 | nominal #1 | acknowledged | parcel x-1: delivered -> in-transit |

What broke:
- parcel x-1 left terminal state delivered for in-transit on event parcel-delivered-1

## Where to look first
- `src/domain.ts:19-19`

```ts
export const TERMINAL_PARCEL_STATES: readonly string[] = ["delivered"];
```

- `src/handlers/parcels.ts:20-20`

```ts
    if (!parcel || TERMINAL_PARCEL_STATES.includes(parcel.status)) return;
```

- `src/handlers/parcels.ts:10-16`

```ts
  bus.on("parcel.scanned", ({ payload }) => {
    const parcel = store.parcels.get(payload.parcelId);
    if (!parcel) return;
    parcel.status = "in-transit";
    parcel.depot = payload.depot;
    store.parcels.save(parcel);
  });
```

- `src/handlers/parcels.ts:5-8`

```ts
  bus.on("parcel.dispatched", ({ payload }) => {
    if (store.parcels.get(payload.parcelId)) return;
    store.parcels.save({ id: payload.parcelId, depot: "origin", status: "dispatched" });
  });
```

- `src/handlers/parcels.ts:18-23`

```ts
  bus.on("parcel.delivered", ({ payload }) => {
    const parcel = store.parcels.get(payload.parcelId);
    if (!parcel || TERMINAL_PARCEL_STATES.includes(parcel.status)) return;
    parcel.status = "delivered";
    store.parcels.save(parcel);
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

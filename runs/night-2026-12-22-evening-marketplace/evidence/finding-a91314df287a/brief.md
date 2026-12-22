# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
A return is refunded only once. (`once:card.refund`)

## The smallest history that shows it (scenario `return-refunded`)
If events arrive in the legal order return.requested, return.waived, return.received, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | return.requested | return-refunded-0 | nominal #1 | acknowledged | itemReturn r-1: (new) -> requested; carrier.buyLabel(r-1) |
| 1 | return.waived | return-refunded-2 | nominal #1 | acknowledged | itemReturn r-1: requested -> waived; card.refund(r-1) |
| 2 | return.received | return-refunded-1 | nominal #1 | acknowledged | itemReturn r-1: waived -> received; card.refund(r-1) |

What broke:
- effect card.refund with key r-1 happened 2 times, by event return-refunded-1

## Where to look first
- `src/handlers/returns.ts:16-16`

```ts
    gateways.card.refund(itemReturn.id, itemReturn.amount);
```

- `src/handlers/returns.ts:25-25`

```ts
    gateways.card.refund(itemReturn.id, itemReturn.amount);
```

- `src/handlers/returns.ts:11-17`

```ts
  bus.on("return.received", ({ payload }) => {
    const itemReturn = store.itemReturns.get(payload.returnId);
    if (!itemReturn || itemReturn.status === "received") return;
    itemReturn.status = "received";
    store.itemReturns.save(itemReturn);
    gateways.card.refund(itemReturn.id, itemReturn.amount);
  });
```

- `src/handlers/returns.ts:4-8`

```ts
  bus.on("return.requested", ({ payload }) => {
    if (store.itemReturns.get(payload.returnId)) return;
    gateways.carrier.buyLabel(payload.returnId);
    store.itemReturns.save({ id: payload.returnId, amount: payload.amount, status: "requested" });
  });
```

- `src/handlers/returns.ts:20-26`

```ts
  bus.on("return.waived", ({ payload }) => {
    const itemReturn = store.itemReturns.get(payload.returnId);
    if (itemReturn?.status !== "requested") return;
    itemReturn.status = "waived";
    store.itemReturns.save(itemReturn);
    gateways.card.refund(itemReturn.id, itemReturn.amount);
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

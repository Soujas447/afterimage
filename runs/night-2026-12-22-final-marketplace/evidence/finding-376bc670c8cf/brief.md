# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
A payout is transferred to the seller's bank only once. (`once:bank.transfer`)

## The smallest history that shows it (scenario `payout-settled`)
If the payout.approved handler crashes right after outside effect 1, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | payout.requested | payout-settled-0 | nominal #1 | acknowledged | payout p-1: (new) -> requested |
| 1 | payout.approved | payout-settled-1 | nominal #1 | not acknowledged (simulated crash after an outside effect) | bank.transfer(p-1) |
| 2 | payout.approved | payout-settled-1 | redelivery #2 | acknowledged | payout p-1: requested -> sent; bank.transfer(p-1) |
| 3 | payout.settled | payout-settled-2 | nominal #1 | acknowledged | payout p-1: sent -> settled |

What broke:
- effect bank.transfer with key p-1 happened 2 times, by event payout-settled-1

## Where to look first
- `src/handlers/payouts.ts:13-13`

```ts
    gateways.bank.transfer(payout.id, payout.amount);
```

- `src/handlers/payouts.ts:10-16`

```ts
  bus.on("payout.approved", ({ payload }) => {
    const payout = store.payouts.get(payload.payoutId);
    if (payout?.status !== "requested") return;
    gateways.bank.transfer(payout.id, payout.amount);
    payout.status = "sent";
    store.payouts.save(payout);
  });
```

- `src/handlers/payouts.ts:5-8`

```ts
  bus.on("payout.requested", ({ payload }) => {
    if (store.payouts.get(payload.payoutId)) return;
    store.payouts.save({ id: payload.payoutId, amount: payload.amount, status: "requested" });
  });
```

- `src/handlers/payouts.ts:18-23`

```ts
  bus.on("payout.settled", ({ payload }) => {
    const payout = store.payouts.get(payload.payoutId);
    if (!payout || TERMINAL_PAYOUT_STATES.includes(payout.status)) return;
    payout.status = "settled";
    store.payouts.save(payout);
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

# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once a giftCard reaches "redeemed" it never changes state. (`terminal-state:giftCard:redeemed`)

## The smallest history that shows it (scenario `gift-card-redeemed`)
If gift-card.activated is delayed until after gift-card.redeemed, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | gift-card.purchased | gift-card-redeemed-0 | nominal #1 | acknowledged | giftCard g-1: (new) -> inactive |
| 1 | gift-card.redeemed | gift-card-redeemed-2 | nominal #1 | acknowledged | giftCard g-1: inactive -> redeemed |
| 2 | gift-card.activated | gift-card-redeemed-1 | delay #1 | acknowledged | giftCard g-1: redeemed -> active |

What broke:
- giftCard g-1 left terminal state redeemed for active on event gift-card-redeemed-1

## Where to look first
- `src/domain.ts:18-18`

```ts
export const TERMINAL_GIFT_CARD_STATES: readonly string[] = ["redeemed"];
```

- `src/handlers/giftCards.ts:19-19`

```ts
    if (!giftCard || TERMINAL_GIFT_CARD_STATES.includes(giftCard.status)) return;
```

- `src/handlers/giftCards.ts:10-15`

```ts
  bus.on("gift-card.activated", ({ payload }) => {
    const giftCard = store.giftCards.get(payload.giftCardId);
    if (!giftCard || giftCard.status === "active") return;
    giftCard.status = "active";
    store.giftCards.save(giftCard);
  });
```

- `src/handlers/giftCards.ts:5-8`

```ts
  bus.on("gift-card.purchased", ({ payload }) => {
    if (store.giftCards.get(payload.giftCardId)) return;
    store.giftCards.save({ id: payload.giftCardId, amount: payload.amount, status: "inactive" });
  });
```

- `src/handlers/giftCards.ts:17-22`

```ts
  bus.on("gift-card.redeemed", ({ payload }) => {
    const giftCard = store.giftCards.get(payload.giftCardId);
    if (!giftCard || TERMINAL_GIFT_CARD_STATES.includes(giftCard.status)) return;
    giftCard.status = "redeemed";
    store.giftCards.save(giftCard);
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

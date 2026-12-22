# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
A reward issues only one voucher. (`once:voucher.issue`)

## The smallest history that shows it (scenario `reward-unlocked`)
If the reward.unlocked handler crashes right after outside effect 1, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | purchase.completed | reward-unlocked-0 | nominal #1 | acknowledged | account c-1: (new) -> active |
| 1 | reward.unlocked | reward-unlocked-1 | nominal #1 | not acknowledged (simulated crash after an outside effect) | voucher.issue(w-1) |
| 2 | reward.unlocked | reward-unlocked-1 | redelivery #2 | acknowledged | voucher.issue(w-1) |

What broke:
- effect voucher.issue with key w-1 happened 2 times, by event reward-unlocked-1

## Where to look first
- `src/handlers/rewards.ts:10-13`

```ts
  bus.on("reward.unlocked", ({ payload }) => {
    if (!store.accounts.get(payload.accountId)) return;
    gateways.voucher.issue(payload.rewardId);
  });
```

- `src/handlers/rewards.ts:4-8`

```ts
  bus.on("purchase.completed", ({ payload }) => {
    const account = store.accounts.get(payload.accountId) ?? { id: payload.accountId, points: 0, status: "active" };
    account.points += payload.points;
    store.accounts.save(account);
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

# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once a dispute reaches "resolved" it never changes state. (`terminal-state:dispute:resolved`)

## The smallest history that shows it (scenario `dispute-resolved`)
If events arrive in the legal order dispute.opened, dispute.resolved, dispute.evidence-added, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | dispute.opened | dispute-resolved-0 | nominal #1 | acknowledged | dispute d-1: (new) -> open |
| 1 | dispute.resolved | dispute-resolved-2 | nominal #1 | acknowledged | dispute d-1: open -> resolved |
| 2 | dispute.evidence-added | dispute-resolved-1 | nominal #1 | acknowledged | dispute d-1: resolved -> under-review |

What broke:
- dispute d-1 left terminal state resolved for under-review on event dispute-resolved-1

## Where to look first
- `src/domain.ts:16-16`

```ts
export const TERMINAL_DISPUTE_STATES: readonly string[] = ["resolved"];
```

- `src/handlers/disputes.ts:19-19`

```ts
    if (!dispute || TERMINAL_DISPUTE_STATES.includes(dispute.status)) return;
```

- `src/handlers/disputes.ts:10-15`

```ts
  bus.on("dispute.evidence-added", ({ payload }) => {
    const dispute = store.disputes.get(payload.disputeId);
    if (!dispute) return;
    dispute.status = "under-review";
    store.disputes.save(dispute);
  });
```

- `src/handlers/disputes.ts:5-8`

```ts
  bus.on("dispute.opened", ({ payload }) => {
    if (store.disputes.get(payload.disputeId)) return;
    store.disputes.save({ id: payload.disputeId, outcome: "", status: "open" });
  });
```

- `src/handlers/disputes.ts:17-23`

```ts
  bus.on("dispute.resolved", ({ payload }) => {
    const dispute = store.disputes.get(payload.disputeId);
    if (!dispute || TERMINAL_DISPUTE_STATES.includes(dispute.status)) return;
    dispute.status = "resolved";
    dispute.outcome = payload.outcome;
    store.disputes.save(dispute);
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

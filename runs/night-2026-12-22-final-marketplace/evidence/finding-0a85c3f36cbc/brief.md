# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once a verification reaches "approved" it never changes state. (`terminal-state:verification:approved`)

## The smallest history that shows it (scenario `verification-timed-out`)
If events arrive in the legal order verification.started, verification.approved, verification.timed-out, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | verification.started | verification-timed-out-0 | nominal #1 | acknowledged | verification v-1: (new) -> pending |
| 1 | verification.approved | verification-timed-out-2 | nominal #1 | acknowledged | verification v-1: pending -> approved |
| 2 | verification.timed-out | verification-timed-out-1 | nominal #1 | acknowledged | verification v-1: approved -> expired |

What broke:
- verification v-1 left terminal state approved for expired on event verification-timed-out-1

## Where to look first
- `src/domain.ts:17-17`

```ts
export const TERMINAL_VERIFICATION_STATES: readonly string[] = ["approved", "expired"];
```

- `src/handlers/verifications.ts:12-12`

```ts
    if (!verification || TERMINAL_VERIFICATION_STATES.includes(verification.status)) return;
```

- `src/handlers/verifications.ts:17-22`

```ts
  bus.on("verification.timed-out", ({ payload }) => {
    const verification = store.verifications.get(payload.verificationId);
    if (!verification || verification.status === "expired") return;
    verification.status = "expired";
    store.verifications.save(verification);
  });
```

- `src/handlers/verifications.ts:5-8`

```ts
  bus.on("verification.started", ({ payload }) => {
    if (store.verifications.get(payload.verificationId)) return;
    store.verifications.save({ id: payload.verificationId, status: "pending" });
  });
```

- `src/handlers/verifications.ts:10-15`

```ts
  bus.on("verification.approved", ({ payload }) => {
    const verification = store.verifications.get(payload.verificationId);
    if (!verification || TERMINAL_VERIFICATION_STATES.includes(verification.status)) return;
    verification.status = "approved";
    store.verifications.save(verification);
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

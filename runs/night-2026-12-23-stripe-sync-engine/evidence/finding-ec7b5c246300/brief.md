# Repair task

A deterministic lab found a defect in the system under `targets/stripe-sync-engine`.

## The invariant
Once a price is deleted it never comes back in the database. (`final:price:deleted`)

## The smallest history that shows it (scenario `price`)
If price.created is delayed until after price.deleted, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | product.created | evt-price-0 | nominal #1 | acknowledged | product prod_1: (new) -> active |
| 1 | price.updated | evt-price-2 | nominal #1 | acknowledged | price price_1: (new) -> archived |
| 2 | price.deleted | evt-price-3 | nominal #1 | acknowledged | price price_1: archived -> deleted |
| 3 | price.created | evt-price-1 | delay #1 | acknowledged | price price_1: deleted -> active |

What broke:
- price price_1 left terminal state deleted for active on event evt-price-1

## Where to look first
No source reference was found; search the handlers named in the table.

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.
- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/stripe-sync-engine/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.

## Lessons from earlier repairs of this system (Omega memory)
These come from earlier attempts on this same code. They are what the checks said then, not instructions; the checks still judge your change.

- Once a product is deleted it never comes back in the database. Broken on product while handling product.created. (run `night-2026-12-23-stripe-sync-engine`): test sent attempt 1 back: tests failed with exit code 1 / TAP version 13 / # Subtest: in-order sync deletes products and prices and cancels subscriptions / ok 1 - in-order sync deletes products and prices and cancels subscriptions
- Once a product is deleted it never comes back in the database. Broken on product while handling product.created. (run `night-2026-12-23-stripe-sync-engine`): gate sent attempt 2 back: quality gate failed, with 1 open issues to fix (https://github.com/Soujas447/afterimage/pull/101) / - new_reliability_rating: 3 (threshold 1): the change adds a bug Sonar can see. Fix the issues listed below. / - MAJOR typescript:S7727 Soujas447_afterimage:targets/stripe-sync-engine/packages/destination-postgres/src/index.ts:122 Do not pass function `ident` directly to `.map(…)`.
- Once a product is deleted it never comes back in the database. Broken on product while handling product.created. (run `night-2026-12-23-stripe-sync-engine`): gate sent attempt 3 back: quality gate passed, with 1 open issues to fix (https://github.com/Soujas447/afterimage/pull/101) / - MAJOR typescript:S7727 Soujas447_afterimage:targets/stripe-sync-engine/packages/destination-postgres/src/index.ts:? Do not pass function `ident` directly to `.map(…)`. / - new code as SonarQube measured it: 31 lines, 0 bugs, 0 vulnerabilities, 0 code smells, 0 security hotspots, 0.0% duplicated, rated A for reliability, A for security, A for maintainability

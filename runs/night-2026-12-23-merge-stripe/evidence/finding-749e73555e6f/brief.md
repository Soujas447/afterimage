# Repair task

A deterministic lab found a defect in the system under `targets/stripe-webhooks`.

## The invariant
Once a price is deleted it never comes back in the database. (`final:price:deleted`)

## The smallest history that shows it (scenario `price-withdrawn`)
If price.created is delayed until after price.deleted, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | product.created | evt-price-withdrawn-0 | nominal #1 | acknowledged | product prod_1: (new) -> active |
| 1 | price.updated | evt-price-withdrawn-2 | nominal #1 | acknowledged | price price_1: (new) -> archived |
| 2 | price.deleted | evt-price-withdrawn-3 | nominal #1 | acknowledged | price price_1: archived -> deleted |
| 3 | price.created | evt-price-withdrawn-1 | delay #1 | acknowledged | price price_1: deleted -> active |

What broke:
- price price_1 left terminal state deleted for active on event evt-price-withdrawn-1

## Where to look first
- `app/api/webhooks/route.ts:47-47`

```ts
        case 'price.created':
```

- `app/api/webhooks/route.ts:43-43`

```ts
        case 'product.created':
```

- `app/api/webhooks/route.ts:48-50`

```ts
        case 'price.updated':
          await upsertPriceRecord(event.data.object as Stripe.Price);
          break;
```

- `app/api/webhooks/route.ts:51-53`

```ts
        case 'price.deleted':
          await deletePriceRecord(event.data.object as Stripe.Price);
          break;
```

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.
- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/stripe-webhooks/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.

## Lessons from earlier repairs of this system (Omega memory)
These come from earlier attempts on this same code. They are what the checks said then, not instructions; the checks still judge your change.

- Once a product is deleted it never comes back in the database. Broken on product while handling product.created. (run `night-2026-12-23-merge-stripe`): the repair was verified after 1 attempt(s); it changed targets/stripe-webhooks/app/api/webhooks/route.ts, targets/stripe-webhooks/product-terminal.test.ts

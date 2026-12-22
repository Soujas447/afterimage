# Repair task

A deterministic lab found a defect in the system under `targets/stripe-webhooks`.

## The invariant
Once a product is deleted it never comes back in the database. (`final:product:deleted`)

## The smallest history that shows it (scenario `product-withdrawn`)
If product.updated is delayed until after product.deleted, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | product.created | evt-product-withdrawn-0 | nominal #1 | acknowledged | product prod_1: (new) -> active |
| 1 | product.deleted | evt-product-withdrawn-2 | nominal #1 | acknowledged | product prod_1: active -> deleted |
| 2 | product.updated | evt-product-withdrawn-1 | delay #1 | acknowledged | product prod_1: deleted -> active |

What broke:
- product prod_1 left terminal state deleted for active on event evt-product-withdrawn-1

## Where to look first
- `app/api/webhooks/route.ts:44-46`

```ts
        case 'product.updated':
          await upsertProductRecord(event.data.object as Stripe.Product);
          break;
```

- `app/api/webhooks/route.ts:43-43`

```ts
        case 'product.created':
```

- `app/api/webhooks/route.ts:54-56`

```ts
        case 'product.deleted':
          await deleteProductRecord(event.data.object as Stripe.Product);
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

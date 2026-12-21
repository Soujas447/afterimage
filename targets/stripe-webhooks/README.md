# Stripe webhooks, from Vercel's subscription starter

This is code we did not write. It is the Stripe webhook of [`vercel/nextjs-subscription-payments`](https://github.com/vercel/nextjs-subscription-payments), copied byte for byte from commit `bdd0813206e47e6b218d42f15a7976c8a0d3c3eb` under its MIT license ([LICENSE](LICENSE), Copyright (c) 2024 Vercel, Inc.). The project is archived. No fault was planted in it.

## Theirs, unmodified
- `app/api/webhooks/route.ts`: receives Stripe's events.
- `utils/supabase/admin.ts`: writes products, prices and subscriptions to the database.
- `utils/stripe/config.ts`, `utils/helpers.ts`, `types_db.ts`
- `LICENSE`

`src/lab/stripeWebhooks.test.ts` checks these files against the hashes of the originals.

## Ours
- `afterimage.fakes.ts`: Stripe and the Supabase database, in memory. The `stripe` and `@supabase/supabase-js` packages resolve to it.
- `afterimage.target.ts`: the adapter AFTERIMAGE loads.

## What to know before trusting a result
- **The rules are ours.** The project does not state that a deleted product must stay deleted; the adapter does. Stripe does not promise to deliver events in order.
- **Their five code files are outside this repository's type check** (`tsconfig.json`), because they need packages and path aliases that are not installed here.
- **Their log output is hidden and their retry waits are skipped** while an event is delivered. No other event arrives during a wait in this setup.
- **Stripe's signature check is not exercised.**
- **A database query runs even if nobody awaits it.** Supabase's runs only when awaited, so a repair that forgets an `await` is not caught here.
- `products.retrieve`, `prices.retrieve` and `subscriptions.retrieve` return Stripe's own latest state, whatever order events arrive in. A deleted object comes back as `{ id, deleted: true }`. For prices that shape is an assumption.
- The webhook runs on serverless functions, so nothing kept in a module variable can be relied on from one event to the next.

## Writing a test
    import { BillingWorld } from "./afterimage.fakes.ts";
    const world = new BillingWorld();
    await world.deliver("product.created", product, 1); // type, Stripe object, when it happened at Stripe
    world.rows("products");

Run them from the repository root: `node --test "targets/stripe-webhooks/**/*.test.ts"`

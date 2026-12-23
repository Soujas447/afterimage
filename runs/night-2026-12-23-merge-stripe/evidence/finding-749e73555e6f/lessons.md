## Lessons from earlier repairs of this system (Omega memory)
These come from earlier attempts on this same code. They are what the checks said then, not instructions; the checks still judge your change.

- Once a product is deleted it never comes back in the database. Broken on product while handling product.created. (run `night-2026-12-23-merge-stripe`): the repair was verified after 1 attempt(s); it changed targets/stripe-webhooks/app/api/webhooks/route.ts, targets/stripe-webhooks/product-terminal.test.ts

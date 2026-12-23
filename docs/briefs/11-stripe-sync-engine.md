# Brief 11: Stripe's own sync engine as a target
`targets/stripe-sync-engine/` holds five files of [`stripe/sync-engine`](https://github.com/stripe/sync-engine) (formerly `supabase/stripe-sync-engine`), copied byte for byte from commit `b4c5bb2113ab8b724144cbdee207bb31b67bb0d3` under Apache-2.0 (`LICENSE.md`). It syncs Stripe webhook events into Postgres and is used in production. Never edit those files or `LICENSE.md`:
- `packages/source-stripe/src/process-event.ts`: turns one Stripe event into protocol messages (`processStripeEvent`).
- `packages/destination-postgres/src/index.ts`: the Postgres destination (`default` export with `setup` and `write`).
- `packages/destination-postgres/src/schemaProjection.ts`: the table DDL.
- `packages/util-postgres/src/upsert.ts`, `sql.ts`: the upsert SQL and its "newer than" guard.

The database is real Postgres: `@electric-sql/pglite` 0.6.4 is installed (in-process Postgres 17, `await PGlite.create()`, `db.query(text, params)` returns `{ rows, affectedRows }`, `db.exec(text)`). Its start takes about 1.6 s, so create one instance per process, lazily, and give every world its own schema (about 1 ms to create).

Write only these files: `targets/stripe-sync-engine/afterimage.fakes.ts`, `afterimage.target.ts`, `afterimage.test.ts`, `README.md`, `src/lab/stripeSyncEngine.test.ts`, and the `exclude` list of `tsconfig.json`. Follow `targets/stripe-webhooks/` as the model: read its three `afterimage.*` files and `src/lab/stripeWebhooks.test.ts` first.

## The fakes (`afterimage.fakes.ts`)
Use `registerHooks` from `node:module`, as `targets/stripe-webhooks/afterimage.fakes.ts` does. Inside `targets/stripe-sync-engine/packages/`, a relative `./x.js` import resolves to `./x.ts` when that file exists. Otherwise these resolve to small stand-ins in this file (or a sibling `afterimage.*.ts` file):
- `pg`: default export with a `Pool` class over the shared PGlite: `query(text, values)` returns `{ rows, rowCount }`, `connect()` returns `{ query, release() }`, `on()`, `end()`, and `totalCount`, `idleCount`, `waitingCount` as 0.
- `@stripe/sync-util-postgres`: re-export `sql`, `ident`, `identList`, `qualifiedTable` from the vendored `sql.ts` and `upsertWithStats` from the vendored `upsert.ts`; `withPgConnectProxy(c)` and `withQueryLogging(pool)` return their argument; `stripSslParams(s)` returns `s`; `sslConfigFromConnectionString()` returns `false`.
- the destination's `./spec.js` (default export `{}`, plus `configSchema`) and `./aws.js` (throws if called); both packages' `./logger.js` (a silent `log` with `debug`, `info`, `warn`, `error`).
- process-event's `./index.js`: `msg.record(p)` returns `{ type: 'record', record: p }` and `msg.source_state(p)` returns `{ type: 'source_state', source_state: p }`, exactly as `createSourceMessageFactory` in `packages/protocol/src/helpers.ts` upstream. Its `./resourceRegistry.js`: `normalizeStripeObjectName(name)` maps `checkout.session`→`checkout_session`, `radar.early_fraud_warning`→`early_fraud_warning`, `entitlements.active_entitlement` and `entitlements.feature`→`active_entitlement`, else returns `name` (upstream's alias table; the OpenAPI aliases do not touch the objects used here).
- Imports that are only types need nothing: type stripping erases them.

## The world
`World.snapshot()` is synchronous and PGlite is not. After every delivery, read the tables and keep the rows in memory; `snapshot()` returns that copy.
- Deliver one event the way the engine does it: build a Stripe event `{ id, type, created: occurredAt / 1000, account: "acct_1", data: { object } }`, run `processStripeEvent(event, {}, catalog, registry, streamNames, "acct_1")`, and pass the messages it yields to the real `destination.write({ config, catalog }, messages)`, consuming everything it yields. A `stream_status` with `status: 'error'` means the event was not acknowledged: throw.
- Before a world's first delivery, run the real `destination.setup({ config, catalog })` once for its schema. `config` is `{ schema: <the world's schema>, url: "postgres://pglite", batch_size: 100 }`.
- The catalog has the streams `product`, `price`, `subscription` and `subscription_item`, each `{ stream: { name, primary_key: [['id'], ['_account_id']], newer_than_field: '_updated_at', json_schema }, system_columns: [] }`, with `json_schema` `{ type: 'object', properties: { id: { type: 'string' }, _account_id: { type: 'string' }, _updated_at: { type: 'integer' } }, required: ['id', '_account_id', '_updated_at'] }`, as `packages/source-stripe/src/catalog.ts` upstream builds them. The registry maps each of those names to `{ tableName: <name> }`. Do not set `revalidate_objects`: revalidation needs Stripe's API, which is not here.
- Histories run one at a time. If a world delivers after a newer world was created, throw rather than share a schema. Drop a world's schema when the next world is set up.
- `_synced_at` and `emitted_at` come from the engine's own clock: leave them out of every snapshot.
- A row that disappears is `deleted`; if it appears again, it is present again. Products and prices are `active` or `archived` from `_raw_data.active`; subscriptions take `_raw_data.status`.

## Scenarios and rules (`afterimage.target.ts`)
Use the same three ordinary flows as `targets/stripe-webhooks/afterimage.target.ts`, with realistic Stripe objects: a product created, renamed and deleted; a price created, archived and deleted; a customer subscribing, falling behind and cancelling. Products carry Stripe's `updated` field, set to the time of their event in seconds; prices do not have one, as in Stripe. Subscriptions carry their `items` with real `si_` ids and `object: 'subscription_item'`.

State the same three rules, `final:product:deleted`, `final:price:deleted` and `final:subscription:canceled`. Their evidence says they come from AFTERIMAGE's adapter; for the two delete rules also quote the project's own comment in `deleteMany`: "deletion is terminal — once an object is deleted it cannot be undeleted."

## Tests
- `src/lab/stripeSyncEngine.test.ts`: the five vendored files and `LICENSE.md` match these sha256 values; and `investigateAll(adapter, { budget: 60 })` runs and every confirmed finding reproduces 3 of 3. Assert what the lab finds, whatever it is, and describe it in the test's name.
  - `LICENSE.md` d1fc4678943ffd076fa50a03e55e4f6c41522584594c31e36dbb6d39b7db9b37
  - `packages/destination-postgres/src/index.ts` 60d5c08cf07ba00f0648da1f5d56f0769adfa2650024c4b3db69fd325b8d6c07
  - `packages/destination-postgres/src/schemaProjection.ts` 97f79da85a5275fdc575d11359515b0d54c30639f4ff6a9e58ecc19b3223b1ee
  - `packages/source-stripe/src/process-event.ts` 322ae68e223bdb6b0e1fa79f9c15ae2b94781e314d82ee3330359fc0f37a79a3
  - `packages/util-postgres/src/sql.ts` c7cc8011a84269cfa51a795e0f842610102493554df3c0de1501d1980ee4e746
  - `packages/util-postgres/src/upsert.ts` 115c9172f756f3bb6777a76f8f6947a1ec8169f88ab4c9c8f5d211af0ace214b
- `afterimage.test.ts`: in-order delivery of each flow leaves the right rows (a deleted product and price are gone, the subscription is `canceled`), and a test of the world itself (state across deliveries, a reappearing row). These are the tests a repair must keep passing.

## README.md
Write it like `targets/stripe-webhooks/README.md`: what is theirs (unmodified, with the commit), what is ours, and what to know before trusting a result. Include: the database is real Postgres (PGlite), not a fake; Stripe's API and revalidation are not exercised; the engine's log output is silenced; their files are outside our type check; the rules are the adapter's; and that before writing this adapter we read the project's open issues, where #364 reports that deletes leave no tombstone.

Add the five vendored `.ts` files to `exclude` in `tsconfig.json`. Finish as `AGENTS.md` says: `node node_modules/typescript/bin/tsc --noEmit`, then `node --test "targets/stripe-sync-engine/**/*.test.ts" src/lab/stripeSyncEngine.test.ts`.

## Review of the first attempt (session sess_65e9f794a25d9883): rejected
The tests passed, but the world does not show what the engine did. Fix all of these:
1. `StripeSyncWorld.deliver` must not edit `#rows` after reading the tables. The snapshot is the database's rows, and nothing else. Keep a set of ids seen per table: an id that was in the table and is gone is reported as an entity with state `deleted`; if its row comes back, it is reported from the row again.
2. Do not write SQL of your own for the engine. `@stripe/sync-util-postgres` re-exports `sql`, `ident`, `identList` and `qualifiedTable` from the vendored `packages/util-postgres/src/sql.ts`, and `upsertWithStats` from the vendored `upsert.ts`. Only the proxy, logging and SSL helpers are stand-ins.
3. Do not create tables yourself: the real `destination.setup` does it (it uses the vendored `schemaProjection.ts`). The world only drops the previous world's schema.
4. One `resolve` hook, without repeated blocks: a table from specifier to stand-in for the packages, and, for imports whose parent is inside `targets/stripe-sync-engine/packages/`, the relative `.js`→`.ts` mapping and the named relative stand-ins (`./logger.js`, `./spec.js`, `./aws.js`, process-event's `./resourceRegistry.js` and `./index.js`). Nothing outside that folder is affected.
5. Small functions and readable lines, no `as never`, complexity under 15: SonarQube reads this file.
6. `src/lab/stripeSyncEngine.test.ts` asserts the exact confirmed findings, the way `src/lab/stripeWebhooks.test.ts` does, after you have run the lab and seen them. `afterimage.test.ts` asserts the rows in-order delivery leaves (product and price `deleted`, subscription `canceled`, its item present), and that the snapshot follows the database (a row deleted, then written again, shows `active`).
7. The README says what the stand-ins are, file by file, as `targets/stripe-webhooks/README.md` does.

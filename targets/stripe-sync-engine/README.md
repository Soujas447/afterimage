# Stripe sync engine

This is [`stripe/sync-engine`](https://github.com/stripe/sync-engine), formerly `supabase/stripe-sync-engine`, copied byte for byte from commit `b4c5bb2113ab8b724144cbdee207bb31b67bb0d3` under Apache-2.0 (`LICENSE.md`). Its files are unmodified and checked against their original hashes in `src/lab/stripeSyncEngine.test.ts`.

## Theirs, unmodified
The vendored source processes Stripe events and writes records through its Postgres destination. The five checked files are `process-event.ts`, destination `index.ts` and `schemaProjection.ts`, and utility `sql.ts` and `upsert.ts`.

## Where a repair goes
A fault found here is in their code, so a repair edits their files on its own branch. The hashes pin the version AFTERIMAGE investigated on `main`; they do not stop a repair branch from changing it. Never edit the `afterimage.*` files to make a finding go away.

So on a repair branch, GitHub's CI fails two tests by design, both in `src/lab/stripeSyncEngine.test.ts`: one checks the files against the originals' hashes, and the other lists the findings in the original. The crew's test step runs this target's own suite and the type check, which a repair must pass.

## Ours
- `afterimage.fakes.ts`: the `pg` Pool uses the shared PGlite instance; `@stripe/sync-util-postgres` re-exports the vendored SQL helpers and `upsertWithStats`, with its connection proxy, query logging and SSL helpers stubbed. The destination's `./spec.js` is an empty spec plus `configSchema`; `./aws.js` throws if called. Both package logger imports resolve to a silent logger. Process-event's `./index.js` provides the protocol `msg` factory, and `./resourceRegistry.js` provides the object-name aliases.
- `afterimage.target.ts`: the adapter, realistic ordinary Stripe flows and adapter-stated invariants.
- `afterimage.test.ts`: in-order flow and world-state regression tests.

The database is real Postgres (PGlite), not a fake. The engine's logs are silenced. These five vendored TypeScript files are excluded from our type check because their workspace packages and dependencies are not installed here.

## Before trusting a result
- Stripe's API and object revalidation are not exercised.
- SonarQube reports three reliability issues in their destination file (`typescript:S3531` twice, `typescript:S2871` once). They are Stripe's, and the file stays as published. On 23 December the project owner marked them Accepted on SonarQube Cloud, each with a comment giving that reason; the gate's conditions were not changed.
- The rules are the adapter's, not guarantees from the project. Before writing this adapter we read the project's open issues; #364 reports that deletes leave no tombstone.
- The engine hard-deletes rows. A row that disappears is shown as `deleted`; if a later write brings it back, it is shown from the row again.
- Stripe itself is simulated: the events and objects come from the adapter's ordinary flows.

Run tests from the repository root: `node --test "targets/stripe-sync-engine/**/*.test.ts" src/lab/stripeSyncEngine.test.ts`.

# Brief 01: project skeleton and shared contract
Create `package.json` (name `afterimage`, private, type module, engines node >=22.18.0, license MIT), `tsconfig.json` (strict, noEmit, module nodenext, allowImportingTsExtensions, erasableSyntaxOnly, noUncheckedIndexedAccess, include src, targets), `LICENSE` (MIT, "AFTERIMAGE contributors", 2026), and `src/model/types.ts`.
Scripts: `check` = `tsc --noEmit`, `test` = `node --test "src/**/*.test.ts" "targets/**/*.test.ts"`. Dependencies: `typescript` (runtime dependency: the cartographer uses its API), `@future-agi/omega-core` 1.8.3, `@future-agi/omega-sdk` 1.8.3, `@future-agi/omega-memory` 1.8.3. Dev: `@types/node` 22. Never install anything from the `@omega` scope.

`src/model/types.ts` exports, all readonly, with short doc comments:
- `DomainEvent`: id, type, source, correlationId, causationIds (string[]), occurredAt (number, logical ms), payload (Record<string, unknown>).
- `Entity`: kind, id, state (string), fields (Record<string, unknown>). `Effect`: kind, key, eventId. `Snapshot`: entities (Entity[]), effects (Effect[]).
- `World`: `deliver(event: DomainEvent): Promise<readonly DomainEvent[]>` (returns events emitted; a throw means not acknowledged), `snapshot(): Snapshot`.
- `Scenario`: id, title, events (DomainEvent[]). `TargetAdapter`: name, createWorld(): World, scenarios, statedInvariants (Invariant[]).
- `SourceRef`: file (repo-relative, forward slashes), line, endLine, excerpt.
- `InvariantRule`, a union on `type`: `terminal-state` {entityKind, state}; `effect-once` {effectKind}.
- `Evidence`: kind (`stated` | `guard` | `declaration` | `test` | `nominal-history`), detail, ref (optional SourceRef).
- `Invariant`: id, rule, statement (plain English), origin (`stated` | `inferred`), confidence (0..1), evidence. Export `isTrusted(invariant): boolean`: stated, or at least two distinct evidence kinds.
- `Perturbation`, a union on `type`: `duplicate` {eventId, afterEventId}; `delay` {eventId, afterEventId}; `reorder` {eventId, beforeEventId}; `crash-before-ack` {eventId}.
- `Delivery`: seq, event, attempt, cause (`nominal` | `duplicate` | `delay` | `reorder` | `redelivery`), acknowledged, error (optional), transitions (Transition[]), effects (Effect[]). `Transition`: entityKind, entityId, from (string | null), to, eventId, seq.
- `ExecutedHistory`: scenarioId, perturbations, deliveries, final (Snapshot).
- `Violation`: invariantId, deliverySeq, explanation.
- `Verdict`: `confirmed` | `suspicious` | `needs-review`.
- `Experiment`: id, scenarioId, hypothesis, perturbations, expected, actual, violations, diverged (boolean), reproductions {attempted, matched}, outcomeHash.
- `Finding`: id, verdict, title, invariantId (string | null), minimal (Experiment), history (ExecutedHistory), related (experiment ids), refs (SourceRef[]).
- `HandlerInfo`: eventType, ref, emits (string[]), writes ({entityKind (string | null), state, ref}[]), guards ({expression, ref}[]), effects ({kind, ref}[]), dedupes (boolean). `RepoModel`: root, handlers, invariants, filesScanned.

Test `isTrusted`. Run npm install, then `npm run check` and `npm test`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createContext, evaluate } from "./explore.ts";
import {
  adapterOf,
  cancelFlow,
  event,
  noResurrectionInvariant,
  placeOrder,
  record,
  resurrectingHandlers,
  statedInvariant,
} from "./fixtures.ts";
import type { Handler } from "./fixtures.ts";
import { minimise } from "./minimise.ts";

test("perturbations that do not matter are removed until the history is 1-minimal", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow], [noResurrectionInvariant]);
  const context = await createContext(adapter, cancelFlow);
  const noisy = {
    perturbations: [
      { type: "crash-before-ack", eventId: "c-1" },
      { type: "duplicate", eventId: "o-1", afterEventId: "c-1" },
      { type: "crash-before-ack", eventId: "o-1" },
    ],
  } as const;
  const result = await minimise(context, noisy, { invariantId: "no-resurrect" });
  assert.deepEqual(result.candidate.perturbations, [
    { type: "duplicate", eventId: "o-1", afterEventId: "c-1" },
  ]);
  assert.equal(result.experiment.violations.length, 1);
  assert.deepEqual(result.experiment.reproductions, { attempted: 3, matched: 3 });
  const without = await evaluate(context, { perturbations: [] });
  assert.deepEqual(without.violations, []);
});

const auditFlow = {
  id: "audit-flow",
  title: "Three audits after an order",
  events: [
    event("o-1", "OrderPlaced"),
    event("n-1", "Audit", ["o-1"]),
    event("n-2", "Audit", ["o-1"]),
    event("n-3", "Audit", ["o-1"]),
  ],
};

/** The first audit is written twice when the third one has already been handled. */
const auditHandlers: Readonly<Record<string, Handler>> = {
  OrderPlaced: placeOrder,
  Audit: (store, incoming) => {
    record(store, "audit", incoming.id, incoming);
    if (incoming.id === "n-1" && store.seen.has("n-3")) record(store, "audit", incoming.id, incoming);
    store.seen.add(incoming.id);
    return [];
  },
};

test("the order is replaced by the legal order nearest the nominal one that still breaks", async () => {
  const invariant = statedInvariant("audit-once", { type: "effect-once", effectKind: "audit" });
  const adapter = adapterOf("audit", auditHandlers, [auditFlow], [invariant]);
  const context = await createContext(adapter, auditFlow);
  const far = {
    perturbations: [{ type: "crash-before-ack", eventId: "o-1" }],
    order: ["o-1", "n-3", "n-2", "n-1"],
  } as const;
  const result = await minimise(context, far, { invariantId: "audit-once" });
  assert.deepEqual(result.candidate.perturbations, []);
  assert.deepEqual(result.candidate.order, ["o-1", "n-2", "n-3", "n-1"]);
  assert.equal(result.experiment.violations.length, 1);
});

test("an order that is not needed is dropped", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow], [noResurrectionInvariant]);
  const context = await createContext(adapter, cancelFlow);
  const start = {
    perturbations: [{ type: "duplicate", eventId: "o-1", afterEventId: "c-1" }],
    order: ["o-1", "c-1"],
  } as const;
  const result = await minimise(context, start, { invariantId: "no-resurrect" });
  assert.equal(result.candidate.order, undefined);
});

test("divergence alone can be the target", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow]);
  const context = await createContext(adapter, cancelFlow);
  const start = {
    perturbations: [
      { type: "crash-before-ack", eventId: "c-1" },
      { type: "duplicate", eventId: "o-1", afterEventId: "c-1" },
    ],
  } as const;
  const result = await minimise(context, start, { invariantId: null });
  assert.equal(result.candidate.perturbations.length, 1);
  assert.equal(result.experiment.diverged, true);
  assert.deepEqual(result.experiment.violations, []);
});

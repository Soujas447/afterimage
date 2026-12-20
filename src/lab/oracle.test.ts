import { test } from "node:test";
import assert from "node:assert/strict";
import type { Invariant, Violation } from "../model/types.ts";
import { executeHistory } from "./execute.ts";
import {
  adapterOf,
  cancelFlow,
  chargeOnceInvariant,
  doubleChargeHandlers,
  guessedInvariant,
  noResurrectionInvariant,
  payFlow,
  resurrectingHandlers,
} from "./fixtures.ts";
import { checkInvariants, judge } from "./oracle.ts";

const noResurrection = noResurrectionInvariant;
const chargeOnce = chargeOnceInvariant;

test("a transition out of a terminal state is a violation at that delivery", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow]);
  const clean = await executeHistory(adapter, cancelFlow, []);
  assert.deepEqual(checkInvariants(clean, [noResurrection]), []);
  const dirty = await executeHistory(adapter, cancelFlow, [
    { type: "duplicate", eventId: "o-1", afterEventId: "c-1" },
  ]);
  const violations = checkInvariants(dirty, [noResurrection]);
  assert.equal(violations.length, 1);
  assert.equal(violations[0]?.invariantId, "no-resurrect");
  assert.equal(violations[0]?.deliverySeq, 2);
});

test("the same effect key twice is a violation, distinct keys are not", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow]);
  const clean = await executeHistory(adapter, payFlow, []);
  assert.deepEqual(checkInvariants(clean, [chargeOnce]), []);
  const dirty = await executeHistory(adapter, payFlow, [
    { type: "duplicate", eventId: "pay-1", afterEventId: "pay-1" },
  ]);
  assert.equal(dirty.deliveries[2]?.cause, "duplicate");
  const violations = checkInvariants(dirty, [chargeOnce]);
  assert.deepEqual(violations.map((v) => v.deliverySeq), [2]);
});

const trusted = chargeOnce;
const guessed = guessedInvariant("guess", { type: "effect-once", effectKind: "email" });
const invariants: Invariant[] = [trusted, guessed];

function broke(id: string): Violation {
  return { invariantId: id, deliverySeq: 0, explanation: "broken" };
}

test("judge follows the verdict table", () => {
  assert.equal(judge([broke("charge-once")], invariants, true, 1), "confirmed");
  assert.equal(judge([broke("guess")], invariants, false, 1), "needs-review");
  assert.equal(judge([broke("guess")], invariants, true, 1), "needs-review");
  assert.equal(judge([], invariants, true, 1), "suspicious");
  assert.equal(judge([], invariants, true, 2), "needs-review");
  assert.equal(judge([], invariants, false, 2), null);
  assert.equal(judge([], invariants, false, 1), null);
});

test("judge ignores violations of unknown invariants and divergence with nothing to diverge from", () => {
  assert.equal(judge([broke("ghost")], invariants, false, 1), null);
  assert.equal(judge([], invariants, true, 0), null);
});

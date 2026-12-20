import { test } from "node:test";
import assert from "node:assert/strict";
import { isTrusted } from "./types.ts";
import type { Evidence, Invariant } from "./types.ts";

function invariant(origin: Invariant["origin"], kinds: readonly Evidence["kind"][]): Invariant {
  return {
    id: "inv-1",
    rule: { type: "effect-once", effectKind: "charge" },
    statement: "A customer is charged at most once per order.",
    origin,
    confidence: 0.5,
    evidence: kinds.map((kind) => ({ kind, detail: `${kind} evidence` })),
  };
}

test("a stated invariant is trusted without evidence", () => {
  assert.equal(isTrusted(invariant("stated", [])), true);
});

test("an inferred invariant with two distinct evidence kinds is trusted", () => {
  assert.equal(isTrusted(invariant("inferred", ["guard", "test"])), true);
});

test("an inferred invariant with one evidence kind is not trusted", () => {
  assert.equal(isTrusted(invariant("inferred", ["guard"])), false);
});

test("repeated evidence of the same kind does not count as independent", () => {
  assert.equal(isTrusted(invariant("inferred", ["guard", "guard", "guard"])), false);
});

test("an inferred invariant with no evidence is not trusted", () => {
  assert.equal(isTrusted(invariant("inferred", [])), false);
});

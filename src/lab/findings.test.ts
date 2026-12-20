import { test } from "node:test";
import assert from "node:assert/strict";
import type { Finding, Invariant } from "../model/types.ts";
import { createContext, evaluate, runExperiment } from "./explore.ts";
import { investigate } from "./findings.ts";
import {
  adapterOf,
  cancelFlow,
  capturePayment,
  chargeOnceInvariant,
  correctHandlers,
  doubleChargeHandlers,
  emailOnceInvariant,
  flaky,
  guessedInvariant,
  noResurrectionInvariant,
  once,
  orderFlow,
  orderSensitiveHandlers,
  payFlow,
  resurrectingHandlers,
  retryConfusedHandlers,
} from "./fixtures.ts";

const allInvariants: readonly Invariant[] = [chargeOnceInvariant, emailOnceInvariant];

function forInvariant(findings: readonly Finding[], invariantId: string): Finding {
  const found = findings.find((finding) => finding.invariantId === invariantId);
  assert.ok(found, `expected a finding for ${invariantId}`);
  return found;
}

test("a correct idempotent target has no findings", async () => {
  const adapter = adapterOf("correct", correctHandlers, [orderFlow], allInvariants);
  assert.deepEqual(await investigate(adapter, orderFlow), []);
});

test("a thrower that recovers on redelivery has no findings", async () => {
  const handlers = { ...correctHandlers, PaymentCaptured: flaky(1, once(capturePayment)) };
  const adapter = adapterOf("recovers", handlers, [orderFlow], allInvariants);
  assert.deepEqual(await investigate(adapter, orderFlow), []);
});

test("a resurrecting target is found with its minimal history and confirmed when trusted", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow], [noResurrectionInvariant]);
  const findings = await investigate(adapter, cancelFlow);
  assert.equal(findings.length, 1);
  const [finding] = findings;
  assert.equal(finding?.verdict, "confirmed");
  assert.equal(finding?.invariantId, "no-resurrect");
  assert.equal(finding?.minimal.perturbations.length, 1);
  assert.deepEqual(finding?.minimal.reproductions, { attempted: 3, matched: 3 });
  assert.ok((finding?.history.deliveries.length ?? 9) <= 3);
  assert.ok((finding?.related.length ?? 0) > 0);
  const context = await createContext(adapter, cancelFlow);
  const without = await evaluate(context, { perturbations: [] });
  assert.deepEqual(without.violations, []);
});

test("the same defect needs review when only a low-confidence invariant sees it", async () => {
  const guess = guessedInvariant("no-resurrect", noResurrectionInvariant.rule);
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow], [guess]);
  const findings = await investigate(adapter, cancelFlow);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.verdict, "needs-review");
});

test("a double effect is found", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow], [chargeOnceInvariant]);
  const findings = await investigate(adapter, payFlow);
  const finding = forInvariant(findings, "charge-once");
  assert.equal(finding.verdict, "confirmed");
  assert.equal(finding.minimal.perturbations.length, 1);
  assert.ok(["duplicate", "crash-before-ack"].includes(finding.minimal.perturbations[0]?.type ?? ""));
});

test("a fault that only a crash-before-ack triggers is found and needs no delay or reorder", async () => {
  const adapter = adapterOf("retry-confused", retryConfusedHandlers, [payFlow], [chargeOnceInvariant]);
  const context = await createContext(adapter, payFlow);
  const crash = await runExperiment(context, {
    perturbations: [{ type: "crash-before-ack", eventId: "pay-1" }],
  });
  assert.equal(crash.experiment.violations.length, 1);
  assert.equal(crash.history.deliveries[1]?.acknowledged, false);
  const later = await evaluate(context, {
    perturbations: [{ type: "duplicate", eventId: "pay-1", afterEventId: "note-1" }],
  });
  assert.deepEqual(later.violations, []);
  const finding = forInvariant(await investigate(adapter, payFlow), "charge-once");
  assert.equal(finding.verdict, "confirmed");
  const types = finding.minimal.perturbations.map((p) => p.type);
  assert.ok(types.length === 1 && !types.includes("delay") && !types.includes("reorder"));
});

test("a legal ordering can break an invariant with no perturbation at all", async () => {
  const adapter = adapterOf("sensitive", orderSensitiveHandlers, [orderFlow], [emailOnceInvariant]);
  const finding = forInvariant(await investigate(adapter, orderFlow), "email-once");
  assert.deepEqual(finding.minimal.perturbations, []);
  assert.equal(finding.verdict, "confirmed");
  assert.equal(finding.minimal.diverged, false);
});

test("divergence without a broken invariant is a suspicious finding grouped by delivering type", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow]);
  const findings = await investigate(adapter, payFlow);
  assert.ok(findings.length >= 2);
  for (const finding of findings) {
    assert.equal(finding.verdict, "suspicious");
    assert.equal(finding.invariantId, null);
    assert.equal(finding.minimal.diverged, true);
    assert.deepEqual(finding.minimal.violations, []);
  }
  assert.equal(new Set(findings.map((f) => f.title)).size, findings.length);
  assert.equal(new Set(findings.map((f) => f.id)).size, findings.length);
});

test("two investigations give identical findings and outcome hashes", async () => {
  const adapter = adapterOf("resurrect", resurrectingHandlers, [cancelFlow], [noResurrectionInvariant]);
  const first = await investigate(adapter, cancelFlow);
  const second = await investigate(adapter, cancelFlow);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  const a = await createContext(adapter, cancelFlow);
  const b = await createContext(adapter, cancelFlow);
  assert.deepEqual([...a.valid.hashes], [...b.valid.hashes]);
  assert.equal(first[0]?.minimal.outcomeHash, second[0]?.minimal.outcomeHash);
});

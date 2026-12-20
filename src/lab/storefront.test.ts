import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mapRepository, mergeInvariants } from "../cartographer/index.ts";
import type { Finding, Invariant } from "../model/types.ts";
import adapter from "../../targets/storefront/afterimage.target.ts";
import { createContext, evaluate } from "./explore.ts";
import { exploreScenario } from "./findings.ts";
import { investigateAll } from "./investigateAll.ts";

const root = fileURLToPath(new URL("../../targets/storefront", import.meta.url));

async function mappedInvariants(): Promise<Invariant[]> {
  const model = await mapRepository(root);
  return mergeInvariants(adapter.statedInvariants, model.invariants);
}

function forInvariant(findings: readonly Finding[], invariantId: string): Finding {
  const found = findings.find((finding) => finding.invariantId === invariantId);
  assert.ok(found, `expected a finding for ${invariantId}`);
  return found;
}

test("the stated refund rule and the inferred one are a single invariant with joined evidence", async () => {
  const invariants = await mappedInvariants();
  const refunds = invariants.filter(
    (invariant) => invariant.rule.type === "effect-once" && invariant.rule.effectKind === "payment.refund",
  );
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0]?.id, "refund-once-per-order");
  assert.equal(refunds[0]?.origin, "stated");
  assert.deepEqual(refunds[0]?.evidence.map((item) => item.kind), ["stated", "declaration"]);
});

test("the storefront's known faults are found and nothing is blamed on the handlers that behave", async () => {
  const invariants = await mappedInvariants();
  const report = await investigateAll(adapter, { invariants });

  const paid = forInvariant(report.findings, "terminal-state:order:cancelled");
  assert.equal(paid.verdict, "confirmed");
  assert.deepEqual(paid.minimal.perturbations, []);
  assert.deepEqual(paid.minimal.reproductions, { attempted: 3, matched: 3 });

  const refund = forInvariant(report.findings, "refund-once-per-order");
  assert.equal(refund.verdict, "confirmed");

  assert.ok(report.findings.some((finding) => finding.invariantId === "effect-once:courier.book"));
  assert.ok(report.findings.some((finding) => finding.invariantId === "terminal-state:subscription:cancelled"));

  assert.ok(report.skippedImpossible > 0);
  assert.deepEqual(report.unexercised, []);
  assert.ok(report.experiments.some((e) => e.perturbations.some((p) => p.type === "crash-after-effect")));
  const keys = report.findings.map((finding) => `${finding.invariantId}|${finding.title}`);
  assert.equal(new Set(keys).size, keys.length);

  const blamed: string[] = [];
  for (const scenario of adapter.scenarios) {
    const { located } = await exploreScenario(adapter, scenario, { invariants });
    blamed.push(...located.map((item) => item.responsible));
  }
  assert.ok(!blamed.includes("order.cancelled"));
  assert.ok(!blamed.includes("shipment.delivered"));
});

test("a crash between the courier booking and saving the shipment books the parcel twice", async () => {
  const invariants = await mappedInvariants();
  const scenario = adapter.scenarios.find((item) => item.id === "order-delivered");
  assert.ok(scenario);
  const context = await createContext(adapter, scenario, { invariants });
  const requested = "evt-o-1-created:payment.captured:shipment.requested";
  const crashed = await evaluate(context, {
    perturbations: [{ type: "crash-after-effect", eventId: requested, effectIndex: 1 }],
  });
  assert.deepEqual(crashed.violations.map((v) => v.invariantId), ["effect-once:courier.book"]);
  const acked = await evaluate(context, { perturbations: [{ type: "crash-before-ack", eventId: requested }] });
  assert.deepEqual(acked.violations, []);
});

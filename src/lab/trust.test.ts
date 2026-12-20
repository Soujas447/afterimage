import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  Delivery,
  ExecutedHistory,
  Experiment,
  Perturbation,
  Snapshot,
} from "../model/types.ts";
import {
  chain,
  chainAdapter,
  crashSensitiveHandlers,
  fundedChain,
  fundedHandlers,
  longChain,
  lossyHandlers,
} from "./chainFixtures.ts";
import { consolidate } from "./consolidate.ts";
import type { LocatedFinding } from "./consolidate.ts";
import { describeDifference } from "./difference.ts";
import {
  ImpossibleHistoryError,
  UnsupportedPerturbationError,
  emittersOf,
  executeHistory,
} from "./execute.ts";
import { createContext, evaluate, neighbourhood, nominalFacts } from "./explore.ts";
import { exploreScenario, investigate } from "./findings.ts";
import { investigateAll } from "./investigateAll.ts";
import { unexercised } from "./oracle.ts";
import { chargeOnceInvariant, event, statedInvariant } from "./fixtures.ts";

const reorderPaid: Perturbation = { type: "reorder", eventId: "p", beforeEventId: "s" };
const delayStarted: Perturbation = { type: "delay", eventId: "s", afterEventId: "p" };
const crashAfterCharge: Perturbation = { type: "crash-after-effect", eventId: "s", effectIndex: 1 };

async function emittersFor(adapter: ReturnType<typeof chainAdapter>, scenario: typeof chain) {
  return emittersOf(scenario, await executeHistory(adapter, scenario, []));
}

function idsOf(history: ExecutedHistory): string[] {
  return history.deliveries.map((delivery) => delivery.event.id);
}

test("the emitter of each scenario event comes from the nominal run", async () => {
  const emitters = await emittersFor(chainAdapter(lossyHandlers, [chain]), chain);
  assert.deepEqual([...emitters], [["p", "s"]]);
});

test("a history that delivers an emitted event before its emission is impossible", async () => {
  const adapter = chainAdapter(lossyHandlers, [chain]);
  const emitters = await emittersFor(adapter, chain);
  for (const perturbation of [reorderPaid, delayStarted]) {
    await assert.rejects(
      executeHistory(adapter, chain, [perturbation], undefined, { emitters }),
      ImpossibleHistoryError,
    );
  }
  const unjudged = await executeHistory(adapter, chain, [reorderPaid]);
  assert.deepEqual(idsOf(unjudged), ["p", "s", "n"]);
});

test("a duplicate, a late copy and an external event overtaking its cause stay legal", async () => {
  const adapter = chainAdapter(lossyHandlers, [chain]);
  const emitters = await emittersFor(adapter, chain);
  const run = (perturbation: Perturbation) =>
    executeHistory(adapter, chain, [perturbation], undefined, { emitters });
  const duplicate = await run({ type: "duplicate", eventId: "p", afterEventId: "n" });
  assert.deepEqual(idsOf(duplicate), ["s", "p", "n", "p"]);
  assert.equal(duplicate.deliveries[3]?.cause, "duplicate");
  const late = await run({ type: "delay", eventId: "p", afterEventId: "n" });
  assert.deepEqual(idsOf(late), ["s", "n", "p"]);
  const overtaking = await run({ type: "reorder", eventId: "n", beforeEventId: "s" });
  assert.deepEqual(idsOf(overtaking), ["n", "s", "p"]);
});

test("an event its handler does not emit in this history is not delivered", async () => {
  const adapter = chainAdapter(fundedHandlers, [fundedChain]);
  const emitters = await emittersFor(adapter, fundedChain);
  assert.deepEqual([...emitters], [["p", "s"]]);
  const nominal = await executeHistory(adapter, fundedChain, [], undefined, { emitters });
  assert.deepEqual(idsOf(nominal), ["f", "s", "p"]);
  const early = await executeHistory(
    adapter,
    fundedChain,
    [{ type: "reorder", eventId: "s", beforeEventId: "f" }],
    undefined,
    { emitters },
  );
  assert.deepEqual(idsOf(early), ["s", "f"]);
  assert.equal(early.final.entities[0]?.state, "funded");
});

test("an emission lost to a crash before the acknowledgement is made good by the redelivery", async () => {
  const adapter = chainAdapter(crashSensitiveHandlers, [chain]);
  const emitters = await emittersFor(adapter, chain);
  const history = await executeHistory(adapter, chain, [{ type: "crash-before-ack", eventId: "s" }], undefined, {
    emitters,
  });
  assert.deepEqual(idsOf(history), ["s", "s", "p", "n"]);
  assert.deepEqual(history.deliveries[2]?.cause, "nominal");
});

test("impossible candidates are skipped and counted, never run", async () => {
  const adapter = chainAdapter(lossyHandlers, [chain]);
  const result = await exploreScenario(adapter, chain);
  assert.ok(result.skipped.impossible > 0);
  assert.equal(result.skipped.unsupported, 0);
  const ran = result.experiments.flatMap((experiment) => experiment.perturbations);
  assert.ok(!ran.some((p) => p.type === "reorder" && p.eventId === "p" && p.beforeEventId === "s"));
});

test("crash-after-effect stops the handler, keeps what it saved and redelivers the event", async () => {
  const adapter = chainAdapter(lossyHandlers, [chain]);
  const history = await executeHistory(adapter, chain, [crashAfterCharge]);
  const [first, second] = history.deliveries;
  assert.equal(first?.acknowledged, false);
  assert.match(first?.error ?? "", /simulated crash/);
  assert.deepEqual(first?.transitions.map((t) => t.to), ["placed"]);
  assert.equal(first?.effects.length, 1);
  assert.equal(second?.cause, "redelivery");
  assert.equal(second?.acknowledged, true);
  assert.deepEqual(idsOf(history), ["s", "s", "p", "n"]);
});

test("a crash that only a mid-handler stop produces is found, and crash-before-ack misses it", async () => {
  const adapter = chainAdapter(crashSensitiveHandlers, [chain], [chargeOnceInvariant]);
  const context = await createContext(adapter, chain);
  const before = await evaluate(context, { perturbations: [{ type: "crash-before-ack", eventId: "s" }] });
  assert.deepEqual(before.violations, []);
  const [finding] = await investigate(adapter, chain);
  assert.equal(finding?.invariantId, "charge-once");
  assert.equal(finding?.verdict, "confirmed");
  assert.deepEqual(finding?.minimal.perturbations, [crashAfterCharge]);
});

test("an adapter that ignores crashAfterEffect is detected and its candidates are skipped", async () => {
  const ignoring = chainAdapter(crashSensitiveHandlers, [chain], [chargeOnceInvariant], false);
  await assert.rejects(executeHistory(ignoring, chain, [crashAfterCharge]), UnsupportedPerturbationError);
  const result = await exploreScenario(ignoring, chain);
  assert.ok(result.skipped.unsupported > 0);
  assert.ok(!result.experiments.some((e) => e.perturbations.some((p) => p.type === "crash-after-effect")));
  assert.deepEqual(await investigate(ignoring, chain), []);
});

test("the neighbourhood adds a crash after each nominal effect only when it is told the counts", async () => {
  const types = (candidates: ReturnType<typeof neighbourhood>) =>
    candidates
      .filter((c) => c.perturbations.length === 1)
      .flatMap((c) => c.perturbations)
      .filter((p) => p.type === "crash-after-effect");
  assert.deepEqual(types(neighbourhood(chain)), []);
  const nominal = await executeHistory(chainAdapter(lossyHandlers, [chain]), chain, []);
  const facts = nominalFacts(nominal);
  assert.deepEqual(facts.effectCounts, { s: 1, p: 0, n: 0 });
  assert.deepEqual(types(neighbourhood(chain, 200, facts)), [crashAfterCharge]);
  const two = neighbourhood(chain, 200, { effectCounts: { s: 2 } });
  assert.deepEqual(
    types(two).map((p) => (p.type === "crash-after-effect" ? p.effectIndex : 0)),
    [1, 2],
  );
  assert.deepEqual(neighbourhood(chain, 200, facts), neighbourhood(chain, 200, facts));
});

test("an invariant whose state or effect never occurred is unexercised", async () => {
  const history = await executeHistory(chainAdapter(lossyHandlers, [chain]), chain, []);
  const reached = statedInvariant("reached", { type: "terminal-state", entityKind: "order", state: "paid" });
  const missing = statedInvariant("missing", { type: "terminal-state", entityKind: "order", state: "refunded" });
  const otherKind = statedInvariant("other-kind", { type: "terminal-state", entityKind: "invoice", state: "paid" });
  const happened = statedInvariant("happened", { type: "effect-once", effectKind: "charge" });
  const never = statedInvariant("never", { type: "effect-once", effectKind: "refund" });
  const found = unexercised([reached, missing, otherKind, happened, never], [history]);
  assert.deepEqual(found.map((i) => i.id), ["missing", "other-kind", "never"]);
  assert.deepEqual(unexercised([reached], []).map((i) => i.id), ["reached"]);
});

const empty: Snapshot = { entities: [], effects: [] };

function snapshotOf(state: string, fields: Record<string, unknown> = {}, effects: string[] = []): Snapshot {
  return {
    entities: [{ kind: "order", id: "o-1", state, fields }],
    effects: effects.map((key) => ({ kind: "payment.refund", key, eventId: "e" })),
  };
}

test("a divergence title names the first differing entity or effect", () => {
  const ids = new Set(["e", "e2"]);
  const title = (expected: Snapshot, actual: Snapshot, unanimous = true) =>
    describeDifference(expected, actual, ids, unanimous);
  assert.equal(
    title(snapshotOf("delivered"), snapshotOf("paid")),
    'order o-1 ends "paid"; every valid ordering ends "delivered"',
  );
  assert.equal(
    title(snapshotOf("delivered"), snapshotOf("paid"), false),
    'order o-1 ends "paid"; the nominal ordering ends "delivered"',
  );
  assert.equal(title(snapshotOf("paid"), empty), 'order o-1 is never created; every valid ordering ends "paid"');
  assert.equal(title(empty, snapshotOf("paid")), 'order o-1 ends "paid"; every valid ordering never creates it');
  assert.equal(
    title(snapshotOf("paid", { renewals: 1 }), snapshotOf("paid", { renewals: 0 })),
    "order o-1 ends with renewals 0; every valid ordering ends with renewals 1",
  );
  assert.equal(
    title(snapshotOf("paid", { lastEvent: "e" }), snapshotOf("paid", { lastEvent: "e2" })),
    'the final state matches no valid ordering',
  );
  assert.equal(
    title(snapshotOf("paid", {}, ["o-1"]), snapshotOf("paid", {}, ["o-1", "o-1"])),
    "effect payment.refund o-1 happens 2 times; every valid ordering has it 1 time",
  );
});

test("a lost emission is a finding against the handler that failed to emit, titled by what differs", async () => {
  const adapter = chainAdapter(lossyHandlers, [chain]);
  const { located } = await exploreScenario(adapter, chain);
  const lost = located.find((item) => item.finding.title.startsWith("order o-1 ends"));
  assert.equal(lost?.finding.title, 'order o-1 ends "placed"; every valid ordering ends "paid"');
  assert.equal(lost?.responsible, "Started");
  assert.equal(lost?.finding.verdict, "suspicious");
});

function fakeFinding(
  invariantId: string | null,
  responsible: string,
  id: string,
  size: { perturbations: number; deliveries: number },
  related: string[] = [],
): LocatedFinding {
  const perturbations = Array.from({ length: size.perturbations }, (): Perturbation => ({
    type: "crash-before-ack",
    eventId: "a",
  }));
  const minimal: Experiment = {
    id,
    scenarioId: "scenario",
    hypothesis: "h",
    perturbations,
    expected: empty,
    actual: empty,
    violations: [],
    diverged: invariantId === null,
    reproductions: { attempted: 3, matched: 3 },
    outcomeHash: id,
  };
  const deliveries = Array.from({ length: size.deliveries }, (_, seq): Delivery => ({
    seq,
    event: event(`e${seq}`, "T"),
    attempt: 1,
    cause: "nominal",
    acknowledged: true,
    transitions: [],
    effects: [],
  }));
  const history: ExecutedHistory = { scenarioId: "scenario", perturbations, deliveries, final: empty };
  const finding = {
    id: `finding-${id}`,
    verdict: "confirmed",
    title: `title ${id}`,
    invariantId,
    minimal,
    history,
    related,
    refs: [],
  } as const;
  return { finding, responsible };
}

test("findings with the same invariant and responsible event type merge into the smallest", () => {
  const merged = consolidate([
    fakeFinding("inv", "Paid", "big", { perturbations: 2, deliveries: 5 }, ["r1"]),
    fakeFinding("inv", "Paid", "small", { perturbations: 1, deliveries: 6 }, ["r2"]),
    fakeFinding("inv", "Shipped", "other-type", { perturbations: 1, deliveries: 3 }),
    fakeFinding("other-inv", "Paid", "other-invariant", { perturbations: 1, deliveries: 3 }),
  ]);
  assert.deepEqual(merged.map((f) => f.minimal.id), ["small", "other-type", "other-invariant"]);
  assert.deepEqual([...(merged[0]?.related ?? [])].sort(), ["big", "r1", "r2"]);
});

test("a divergence blamed on an event type that breaks an invariant is dropped, the rest merge by type", () => {
  const merged = consolidate([
    fakeFinding("inv", "Paid", "violation", { perturbations: 1, deliveries: 4 }),
    fakeFinding(null, "Paid", "same-type", { perturbations: 1, deliveries: 3 }),
    fakeFinding(null, "Noted", "noted-big", { perturbations: 2, deliveries: 3 }),
    fakeFinding(null, "Noted", "noted-small", { perturbations: 1, deliveries: 3 }),
    fakeFinding(null, "Shipped", "shipped", { perturbations: 1, deliveries: 3 }),
  ]);
  assert.deepEqual(merged.map((f) => f.minimal.id), ["violation", "noted-small", "shipped"]);
});

test("investigateAll gives one finding per problem across scenarios and reports what it skipped", async () => {
  const adapter = chainAdapter(crashSensitiveHandlers, [longChain, chain], [chargeOnceInvariant, noRefund()]);
  const report = await investigateAll(adapter);
  const charge = report.findings.filter((finding) => finding.invariantId === "charge-once");
  assert.equal(charge.length, 1);
  assert.equal(charge[0]?.minimal.scenarioId, "chain");
  assert.ok((charge[0]?.related.length ?? 0) > 0);
  assert.ok(report.experiments.length > 0);
  assert.ok(report.historiesRun > report.experiments.length);
  assert.ok(report.skippedImpossible > 0);
  assert.equal(report.skippedUnsupported, 0);
  assert.deepEqual(report.unexercised.map((invariant) => invariant.id), ["no-refund"]);
});

function noRefund() {
  return statedInvariant("no-refund", { type: "effect-once", effectKind: "refund" });
}

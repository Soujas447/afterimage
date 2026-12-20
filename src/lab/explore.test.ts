import { test } from "node:test";
import assert from "node:assert/strict";
import { planSchedule } from "./execute.ts";
import { DEFAULT_BUDGET, createContext, neighbourhood, runExperiment } from "./explore.ts";
import {
  adapterOf,
  cancelFlow,
  chargeOnceInvariant,
  doubleChargeHandlers,
  orderFlow,
  payFlow,
} from "./fixtures.ts";

function schedule(candidate: ReturnType<typeof neighbourhood>[number]): string {
  const plan = planSchedule(orderFlow, candidate.perturbations, candidate.order);
  return JSON.stringify([plan.items.map((item) => item.event.id), [...plan.crashes]]);
}

test("the neighbourhood is deterministic and has no two candidates with one schedule", () => {
  const first = neighbourhood(orderFlow);
  assert.deepEqual(first, neighbourhood(orderFlow));
  assert.equal(new Set(first.map(schedule)).size, first.length);
});

test("singles come first, then legal orderings, then pairs", () => {
  const sizes = neighbourhood(orderFlow).map((c) => (c.order ? "order" : String(c.perturbations.length)));
  const firstOrder = sizes.indexOf("order");
  const firstPair = sizes.indexOf("2");
  assert.ok(firstOrder > 0 && firstPair > firstOrder);
  assert.ok(sizes.slice(0, firstOrder).every((size) => size === "1"));
  assert.equal(sizes.filter((size) => size === "order").length, 2);
});

test("a legal ordering with no perturbation is included, and the nominal one is not", () => {
  const orders = neighbourhood(orderFlow).filter((c) => c.order !== undefined);
  assert.deepEqual(
    orders.map((c) => c.order),
    [
      ["o-1", "pay-1", "ship-1", "note-1"],
      ["o-1", "note-1", "pay-1", "ship-1"],
    ],
  );
  assert.ok(orders.every((c) => c.perturbations.length === 0));
});

test("every kind of single perturbation is present", () => {
  const types = new Set(neighbourhood(cancelFlow).flatMap((c) => c.perturbations.map((p) => p.type)));
  assert.deepEqual([...types].sort(), ["crash-before-ack", "delay", "duplicate", "reorder"]);
});

test("the budget caps the result and the default is generous", () => {
  assert.equal(neighbourhood(orderFlow, 5).length, 5);
  assert.deepEqual(neighbourhood(orderFlow, 5), neighbourhood(orderFlow).slice(0, 5));
  assert.ok(neighbourhood(orderFlow).length <= DEFAULT_BUDGET);
});

test("an experiment names event types in one sentence and reproduces three times", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow], [chargeOnceInvariant]);
  const context = await createContext(adapter, payFlow);
  const run = await runExperiment(context, {
    perturbations: [{ type: "duplicate", eventId: "pay-1", afterEventId: "note-1" }],
  });
  const { experiment } = run;
  assert.match(experiment.hypothesis, /PaymentCaptured is delivered a second time after CustomerNotified/);
  assert.ok(!experiment.hypothesis.includes("\n"));
  assert.deepEqual(experiment.reproductions, { attempted: 3, matched: 3 });
  assert.equal(experiment.violations.length, 1);
  assert.equal(experiment.diverged, true);
  assert.notDeepEqual(experiment.actual, experiment.expected);
  assert.equal(run.history.deliveries.length, 4);
});

test("a legal ordering is an experiment too, and does not diverge from a correct target", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow], [chargeOnceInvariant]);
  const context = await createContext(adapter, payFlow);
  const run = await runExperiment(context, {
    perturbations: [],
    order: ["o-1", "note-1", "pay-1"],
  });
  assert.match(run.experiment.hypothesis, /legal order OrderPlaced, CustomerNotified, PaymentCaptured/);
  assert.equal(run.experiment.diverged, false);
  assert.deepEqual(run.experiment.violations, []);
});

test("experiment ids are stable and differ between candidates", async () => {
  const adapter = adapterOf("double", doubleChargeHandlers, [payFlow]);
  const context = await createContext(adapter, payFlow);
  const crash = { perturbations: [{ type: "crash-before-ack", eventId: "pay-1" }] } as const;
  const a = await runExperiment(context, crash);
  const b = await runExperiment(context, crash);
  const c = await runExperiment(context, { perturbations: [] });
  assert.equal(a.experiment.id, b.experiment.id);
  assert.notEqual(a.experiment.id, c.experiment.id);
});

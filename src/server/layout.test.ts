import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { layoutHistory, moveSelection, relatedTo, validOrder } from "../../ui/layout.js";
import { readRun } from "../report/run.ts";
import { buildHistoryView } from "./history.ts";
import type { HistoryView } from "./history.ts";

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "test-fixtures", "live-run-2026-12-20");

function realView(): HistoryView {
  const state = readRun(FIXTURE).state;
  assert.ok(state !== null);
  const finding = state.findings["finding-409313c0b853"];
  assert.ok(finding !== undefined);
  return buildHistoryView(finding, state.invariants);
}

test("the layout is a pure function of the view", () => {
  const view = realView();
  assert.deepEqual(layoutHistory(view), layoutHistory(structuredClone(view)));
});

test("the real duplicate is drawn as a fork and the valid history drops it", () => {
  const layout = layoutHistory(realView());
  assert.ok(layout.threads.some((thread) => thread.shape === "fork"));
  assert.equal(layout.valid.dropped.length, 1);
  assert.ok(layout.deliveries.some((delivery) => delivery.violated));
  assert.ok(layout.tracks.some((track) => track.breaks.length > 0));
});

function syntheticView(order: readonly string[]): HistoryView {
  const ids = ["a", "b", "c"];
  return {
    findingId: "f",
    scenarioId: "s",
    perturbations: [],
    events: ids.map((id, index) => ({ id, type: `t.${id}`, source: "x", correlationId: "k", causationIds: [], occurredAt: index, payload: {}, deliveries: [order.indexOf(id) + 1] })),
    deliveries: order.map((id, index) => ({ seq: index + 1, eventId: id, attempt: 1, cause: "nominal", acknowledged: true, error: null, emitted: [], transitions: [], effects: [] })),
    edges: [],
    violations: [],
    refs: [],
  };
}

test("an undisturbed history has only vertical threads and a late one is a slant", () => {
  assert.ok(layoutHistory(syntheticView(["a", "b", "c"])).threads.every((thread) => thread.shape === "vertical"));
  const late = layoutHistory(syntheticView(["b", "c", "a"]));
  assert.ok(late.threads.some((thread) => thread.shape === "slant"));
});

test("the valid order puts causes first and survives a cycle", () => {
  const events = syntheticView(["a", "b", "c"]).events;
  assert.deepEqual(validOrder(events, [{ from: "c", to: "a", kind: "observed" }]), ["b", "c", "a"]);
  const cycle = validOrder(events, [{ from: "a", to: "b", kind: "observed" }, { from: "b", to: "a", kind: "observed" }]);
  assert.deepEqual([...cycle].sort(), ["a", "b", "c"]);
});

test("arrow keys stay on the rails and selecting an event relates its deliveries", () => {
  const view = syntheticView(["b", "c", "a"]);
  assert.deepEqual(moveSelection(view, { rail: "upper", index: 0 }, "ArrowLeft"), { rail: "upper", index: 0 });
  assert.deepEqual(moveSelection(view, { rail: "upper", index: 2 }, "ArrowRight"), { rail: "upper", index: 2 });
  assert.deepEqual(moveSelection(view, { rail: "upper", index: 0 }, "ArrowDown"), { rail: "lower", index: 2 });
  assert.deepEqual(moveSelection(view, { rail: "lower", index: 2 }, "ArrowUp"), { rail: "upper", index: 0 });
  const related = relatedTo(view, { rail: "upper", index: 0 });
  assert.equal(related.eventId, "a");
  assert.deepEqual([...related.deliveries], [3]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { causalGraph, linearExtensions } from "./causal.ts";
import { event, orderFlow } from "./fixtures.ts";

test("ancestors are transitive", () => {
  const graph = causalGraph(orderFlow.events);
  assert.deepEqual([...(graph.ancestors.get("ship-1") ?? [])].sort(), ["o-1", "pay-1"]);
  assert.deepEqual([...(graph.ancestors.get("o-1") ?? [])], []);
});

test("a cycle is rejected", () => {
  const cyclic = [event("a", "A", ["b"]), event("b", "B", ["a"])];
  assert.throws(() => causalGraph(cyclic), /cycle/);
  assert.throws(() => causalGraph([event("a", "A", ["a"])]), /cycle/);
});

test("an unknown cause is rejected", () => {
  assert.throws(() => causalGraph([event("a", "A", ["ghost"])]), /unknown cause ghost/);
});

test("a duplicate event id is rejected", () => {
  assert.throws(() => causalGraph([event("a", "A"), event("a", "A")]), /duplicate/);
});

test("linear extensions are valid, complete and start with the supplied order", () => {
  const { orders, truncated } = linearExtensions(orderFlow.events, 100);
  assert.equal(truncated, false);
  assert.deepEqual(orders, [
    ["o-1", "pay-1", "note-1", "ship-1"],
    ["o-1", "pay-1", "ship-1", "note-1"],
    ["o-1", "note-1", "pay-1", "ship-1"],
  ]);
});

test("linear extensions report truncation at the limit", () => {
  const result = linearExtensions(orderFlow.events, 2);
  assert.equal(result.orders.length, 2);
  assert.equal(result.truncated, true);
  assert.equal(linearExtensions(orderFlow.events, 3).truncated, false);
});

test("events with no causes can be ordered freely", () => {
  const free = [event("a", "A"), event("b", "B"), event("c", "C")];
  assert.equal(linearExtensions(free, 100).orders.length, 6);
});

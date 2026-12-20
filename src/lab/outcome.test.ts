import { test } from "node:test";
import assert from "node:assert/strict";
import type { Snapshot } from "../model/types.ts";
import { executeHistory } from "./execute.ts";
import { adapterOf, correctHandlers, orderFlow } from "./fixtures.ts";
import { differingKinds, hashOutcome, outcomeOf, validOutcomes } from "./outcome.ts";

const ids = new Set(["e1", "e2"]);

function snapshot(entityFields: Record<string, unknown>, effectEventId: string): Snapshot {
  return {
    entities: [{ kind: "order", id: "o", state: "paid", fields: entityFields }],
    effects: [
      { kind: "charge", key: "o", eventId: effectEventId },
      { kind: "email", key: "o", eventId: effectEventId },
    ],
  };
}

test("event ids do not change the outcome", () => {
  const a = snapshot({ amount: 5, last: "e1" }, "e1");
  const b = snapshot({ last: "e2", amount: 5 }, "e2");
  assert.equal(outcomeOf(a, ids), outcomeOf(b, ids));
  assert.equal(hashOutcome(a, ids), hashOutcome(b, ids));
  assert.notEqual(outcomeOf(a), outcomeOf(b));
});

test("effects are a multiset: order is ignored, repeats are not", () => {
  const base = snapshot({}, "e1");
  const reversed: Snapshot = { ...base, effects: [...base.effects].reverse() };
  assert.equal(outcomeOf(base, ids), outcomeOf(reversed, ids));
  const doubled: Snapshot = { ...base, effects: [...base.effects, ...base.effects] };
  assert.notEqual(outcomeOf(base, ids), outcomeOf(doubled, ids));
});

test("the outcome is valid JSON with sorted keys and a sha256 hash", () => {
  const text = outcomeOf(snapshot({ b: 1, a: 2 }, "e1"), ids);
  const parsed = JSON.parse(text) as { entities: { fields: object }[] };
  assert.deepEqual(Object.keys(parsed.entities[0]?.fields ?? {}), ["a", "b"]);
  assert.match(hashOutcome(snapshot({}, "e1")), /^[0-9a-f]{64}$/);
});

test("differing kinds names the kinds that changed", () => {
  const before = snapshot({ amount: 5 }, "e1");
  const after: Snapshot = { entities: before.entities, effects: [...before.effects, ...before.effects] };
  assert.deepEqual(differingKinds(before, after, ids), ["charge", "email"]);
  assert.deepEqual(differingKinds(before, before, ids), []);
});

test("every valid order of a correct target reaches the same outcome", async () => {
  const adapter = adapterOf("correct", correctHandlers, [orderFlow]);
  const valid = await validOutcomes(adapter, orderFlow, 100);
  assert.equal(valid.extensions, 3);
  assert.equal(valid.hashes.size, 1);
  assert.equal(valid.truncated, false);
  const history = await executeHistory(adapter, orderFlow, []);
  const [hash] = [...valid.hashes];
  assert.equal(hashOutcome(history.final, new Set(orderFlow.events.map((e) => e.id))), hash);
});

test("valid outcomes report a truncated enumeration", async () => {
  const adapter = adapterOf("correct", correctHandlers, [orderFlow]);
  const valid = await validOutcomes(adapter, orderFlow, 1);
  assert.equal(valid.extensions, 1);
  assert.equal(valid.truncated, true);
});

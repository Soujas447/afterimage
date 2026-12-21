import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "../../afterimage.target.ts";

test("redelivering a capture after shipment delivery preserves the terminal order state", async () => {
  const world = adapter.createWorld();
  const scenario = adapter.scenarios.find((item) => item.id === "order-delivered");
  assert.ok(scenario);
  for (const event of scenario.events) await world.deliver(event);
  const capture = scenario.events.find((event) => event.type === "payment.captured");
  assert.ok(capture);
  await world.deliver(capture);
  assert.equal(world.snapshot().entities.find((entity) => entity.id === "o-1")?.state, "delivered");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "./afterimage.target.ts";

test("in-order sync deletes products and prices and cancels subscriptions", async () => {
  const states: string[][] = [];
  for (const scenario of adapter.scenarios) {
    const world = adapter.createWorld();
    for (const event of scenario.events) await world.deliver(event);
    states.push(world.snapshot().entities.map((entity) => `${entity.kind}:${entity.state}`));
  }
  assert.ok(states[0]?.includes("product:deleted"));
  assert.ok(states[1]?.includes("price:deleted"));
  assert.ok(states[2]?.includes("subscription:canceled"));
  assert.ok(states[2]?.includes("subscription_item:active"));
});

test("world retains its snapshot across deliveries and a later upsert can reappear", async () => {
  const world = adapter.createWorld();
  const product = adapter.scenarios[0]!.events[0]!;
  await world.deliver(product);
  assert.equal(world.snapshot().entities.find((entity) => entity.kind === "product")?.state, "active");
  const deleted = { ...product, id: "evt-delete", type: "product.deleted", occurredAt: 1000, payload: { ...product.payload, deleted: true, active: false } };
  await world.deliver(deleted);
  assert.equal(world.snapshot().entities.find((entity) => entity.kind === "product")?.state, "deleted");
  const recreated = { ...product, id: "evt-recreate", type: "product.created", occurredAt: 2000 };
  await world.deliver(recreated);
  assert.equal(world.snapshot().entities.find((entity) => entity.kind === "product")?.state, "active");
});

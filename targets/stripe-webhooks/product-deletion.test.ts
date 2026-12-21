import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Solo plan", images: [], metadata: {} };

test("a delayed product update cannot restore a deleted product", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("product.deleted", product, 3);
  await world.deliver("product.updated", { ...product, name: "Changed" }, 2);
  assert.deepEqual(world.rows("products"), []);
});

test("a delayed product creation cannot restore a deleted product", async () => {
  const world = new BillingWorld();
  await world.deliver("product.deleted", product, 2);
  await world.deliver("product.created", product, 1);
  assert.deepEqual(world.rows("products"), []);
});

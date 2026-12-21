import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "../../../afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Plan", images: [], metadata: {} };

test("a delayed product update cannot recreate a deleted product", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("product.deleted", product, 3);
  await world.deliver("product.updated", { ...product, name: "Changed" }, 2);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), ["prod_1"]);
});

test("a delayed product creation cannot recreate a deleted product", async () => {
  const world = new BillingWorld();
  await world.deliver("product.deleted", product, 3);
  await world.deliver("product.created", product, 1);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), ["prod_1"]);
});

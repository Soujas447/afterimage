import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

test("late product create and update events cannot restore a deleted product", async () => {
  const world = new BillingWorld();
  const product = { id: "prod_withdrawn", active: true, name: "Plan", images: [], metadata: {} };

  await world.deliver("product.deleted", product, 3);
  await world.deliver("product.created", product, 1);
  await world.deliver("product.updated", { ...product, name: "Updated plan" }, 2);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), ["prod_withdrawn"]);
});

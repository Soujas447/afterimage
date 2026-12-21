import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

test("a delayed product creation cannot restore a deleted product", async () => {
  const world = new BillingWorld();
  const product = { id: "prod_1", active: true, name: "Team plan", images: [], metadata: {} };

  await world.deliver("product.deleted", product, 2);
  await world.deliver("product.created", product, 0);
  await world.deliver("product.updated", product, 1);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), ["prod_1"]);
});

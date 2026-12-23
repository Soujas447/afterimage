import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Team plan", description: null, images: [], metadata: {} };

test("a delayed product creation or update cannot restore a deleted product", async () => {
  const world = new BillingWorld();
  await world.deliver("product.deleted", product, 2);
  await world.deliver("product.created", product, 0);
  await world.deliver("product.updated", { ...product, name: "Team plan (old)" }, 1);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), ["prod_1"]);
});

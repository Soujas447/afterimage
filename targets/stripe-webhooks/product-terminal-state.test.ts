import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = {
  id: "prod_withdrawn",
  active: true,
  name: "Withdrawn plan",
  description: null,
  images: [],
  metadata: {},
};

test("a delayed product creation cannot restore a deleted product", async () => {
  const world = new BillingWorld();

  await world.deliver("product.deleted", product, 2);
  await world.deliver("product.created", product, 1);

  assert.deepEqual(world.rows("products"), []);
  assert.deepEqual(world.deleted("products"), [product.id]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Plan", images: [], metadata: {} };
const price = { id: "price_1", product: "prod_1", active: true, currency: "usd", type: "one_time", unit_amount: 500 };

test("a delayed price update cannot restore a deleted price", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("price.created", price, 2);
  await world.deliver("price.deleted", price, 4);
  await world.deliver("price.updated", { ...price, active: false }, 3);
  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_1"]);
});

test("a delayed price creation cannot restore a deleted price", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("price.deleted", price, 4);
  await world.deliver("price.created", price, 2);
  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_1"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Plan", images: [], metadata: {} };
const price = { id: "price_1", product: "prod_1", active: true, currency: "usd", type: "one_time", unit_amount: 500 };
const archived = { ...price, active: false };

test("a delayed price.created cannot restore a deleted price", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("price.updated", archived, 2);
  await world.deliver("price.deleted", archived, 3);
  await world.deliver("price.created", price, 1);

  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_1"]);

  const updatedWorld = new BillingWorld();
  await updatedWorld.deliver("product.created", product, 1);
  await updatedWorld.deliver("price.deleted", price, 3);
  await updatedWorld.deliver("price.updated", archived, 2);

  assert.deepEqual(updatedWorld.rows("prices"), []);
  assert.deepEqual(updatedWorld.deleted("prices"), ["price_1"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

test("a delayed price creation cannot restore a deleted price", async () => {
  const world = new BillingWorld();
  const product = { id: "prod_1", active: true, name: "Team plan", images: [], metadata: {} };
  const price = { id: "price_1", product: "prod_1", active: true, currency: "usd", type: "one_time", unit_amount: 1200 };

  await world.deliver("product.created", product, 0);
  await world.deliver("price.updated", { ...price, active: false }, 2);
  await world.deliver("price.deleted", { ...price, active: false }, 3);
  await world.deliver("price.created", price, 1);

  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_1"]);
});

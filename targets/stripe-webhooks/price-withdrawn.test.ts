import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";

const product = { id: "prod_1", active: true, name: "Team plan", images: [], metadata: {} };
const price = { id: "price_1", product: "prod_1", active: true, currency: "usd", type: "recurring", unit_amount: 1200 };
const archived = { ...price, active: false };

test("a delayed price update cannot restore a price after its deletion", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 0);
  await world.deliver("price.created", price, 1);
  await world.deliver("price.deleted", price, 3);
  await world.deliver("price.updated", archived, 2);

  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_1"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingWorld } from "./afterimage.fakes.ts";
import adapter from "./afterimage.target.ts";

const product = { id: "prod_9", active: true, name: "Solo plan", images: [], metadata: {} };
const price = { id: "price_9", product: "prod_9", active: true, currency: "eur", type: "one_time", unit_amount: 500 };

test("a product and its price are saved, and the price can be deleted", async () => {
  const world = new BillingWorld();
  await world.deliver("product.created", product, 1);
  await world.deliver("price.created", price, 2);
  assert.equal(world.rows("prices")[0]?.["unit_amount"], 500);
  await world.deliver("price.deleted", price, 3);
  assert.deepEqual(world.rows("prices"), []);
  assert.deepEqual(world.deleted("prices"), ["price_9"]);
});

test("a price whose product is missing is refused, so Stripe sends it again", async () => {
  await assert.rejects(new BillingWorld().deliver("price.created", price, 1), /the webhook answered 400/);
});

test("two worlds share nothing", async () => {
  const first = new BillingWorld();
  const second = new BillingWorld();
  await first.deliver("product.created", product, 1);
  await second.deliver("product.created", { ...product, name: "Other" }, 1);
  assert.equal(first.rows("products")[0]?.["name"], "Solo plan");
});

test("every scenario is accepted in order and reaches its last state", async () => {
  const last: string[] = [];
  for (const scenario of adapter.scenarios) {
    const world = adapter.createWorld();
    for (const event of scenario.events) await world.deliver(event);
    last.push(world.snapshot().entities.at(-1)?.state ?? "");
  }
  assert.deepEqual(last, ["deleted", "deleted", "canceled"]);
});

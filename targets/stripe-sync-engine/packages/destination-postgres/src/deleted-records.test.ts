import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "../../../afterimage.target.ts";

test("a delayed price creation cannot restore a deleted price", async () => {
  const scenario = adapter.scenarios.find(({ id }) => id === "price");
  assert.ok(scenario);
  const world = adapter.createWorld();
  const [productCreated, priceCreated, priceUpdated, priceDeleted] = scenario.events;
  assert.ok(productCreated && priceCreated && priceUpdated && priceDeleted);

  await world.deliver(productCreated);
  await world.deliver(priceUpdated);
  await world.deliver(priceDeleted);
  await world.deliver(priceDeleted);
  await world.deliver(priceCreated);

  assert.equal(
    world.snapshot().entities.find(({ kind, id }) => kind === "price" && id === "price_1")?.state,
    "deleted"
  );
});

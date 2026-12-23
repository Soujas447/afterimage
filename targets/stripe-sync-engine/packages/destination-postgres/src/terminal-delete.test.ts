import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "../../../afterimage.target.ts";

test("a delayed product creation cannot revive a deleted product", async () => {
  const world = adapter.createWorld();
  const [created, updated, deleted] = adapter.scenarios[0]!.events;
  await world.deliver(updated!);
  await world.deliver(deleted!);
  await world.deliver(created!);
  assert.equal(world.snapshot().entities.find((entity) => entity.kind === "product")?.state, "deleted");
});

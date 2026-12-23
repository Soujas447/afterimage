import assert from "node:assert/strict";
import { test } from "node:test";
import adapter from "./afterimage.target.ts";

test("delayed product updates cannot resurrect a deleted product", async () => {
  const world = adapter.createWorld();
  const [created, updated, deleted] = adapter.scenarios[0]!.events;
  await world.deliver(created!);
  await world.deliver(deleted!);
  await world.deliver(updated!);
  assert.equal(world.snapshot().entities.find((entity) => entity.kind === "product")?.state, "deleted");
});

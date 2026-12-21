import assert from "node:assert/strict";
import { test } from "node:test";
import { compareText } from "./compare.ts";

test("compareText orders by code unit, not by locale", () => {
  assert.equal(compareText("a", "b"), -1);
  assert.equal(compareText("b", "a"), 1);
  assert.equal(compareText("a", "a"), 0);
  assert.deepEqual(["b", "B", "a", "A", "é", "z"].sort(compareText), ["A", "B", "a", "b", "z", "é"]);
});

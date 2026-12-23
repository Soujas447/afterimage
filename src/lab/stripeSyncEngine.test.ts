import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import adapter from "../../targets/stripe-sync-engine/afterimage.target.ts";
import { compareText } from "../compare.ts";
import { investigateAll } from "./investigateAll.ts";

const TARGET = new URL("../../targets/stripe-sync-engine/", import.meta.url);
const ORIGINALS: Readonly<Record<string, string>> = {
  "LICENSE.md": "d1fc4678943ffd076fa50a03e55e4f6c41522584594c31e36dbb6d39b7db9b37",
  "packages/destination-postgres/src/index.ts": "60d5c08cf07ba00f0648da1f5d56f0769adfa2650024c4b3db69fd325b8d6c07",
  "packages/destination-postgres/src/schemaProjection.ts": "97f79da85a5275fdc575d11359515b0d54c30639f4ff6a9e58ecc19b3223b1ee",
  "packages/source-stripe/src/process-event.ts": "322ae68e223bdb6b0e1fa79f9c15ae2b94781e314d82ee3330359fc0f37a79a3",
  "packages/util-postgres/src/sql.ts": "c7cc8011a84269cfa51a795e0f842610102493554df3c0de1501d1980ee4e746",
  "packages/util-postgres/src/upsert.ts": "115c9172f756f3bb6777a76f8f6947a1ec8169f88ab4c9c8f5d211af0ace214b",
};
test("vendored Stripe files are unchanged", () => {
  for (const [file, hash] of Object.entries(ORIGINALS)) assert.equal(createHash("sha256").update(readFileSync(new URL(file, TARGET))).digest("hex"), hash, file);
});
test("late product and price create or update events resurrect hard-deleted rows", async () => {
  const report = await investigateAll(adapter, { budget: 60 });
  const confirmed = report.findings.filter((finding) => finding.verdict === "confirmed");
  const found = confirmed.map((finding) => `${finding.invariantId} ${finding.title.split("while handling ")[1]}`);
  assert.deepEqual(found.sort(compareText), [
    "final:price:deleted price.created.",
    "final:price:deleted price.updated.",
    "final:product:deleted product.created.",
    "final:product:deleted product.updated.",
  ]);
  assert.ok(confirmed.every((finding) => finding.minimal.reproductions.matched === 3));
});

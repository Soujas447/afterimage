import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import adapter from "../../targets/stripe-webhooks/afterimage.target.ts";
import { compareText } from "../compare.ts";
import { investigateAll } from "./investigateAll.ts";

const TARGET = new URL("../../targets/stripe-webhooks/", import.meta.url);

/** sha256 of each file at vercel/nextjs-subscription-payments bdd0813. */
const ORIGINALS: Readonly<Record<string, string>> = {
  LICENSE: "ae663b78a2f4f6e0892b358a926846613b8984447c1fd9766703be4f76a60788",
  "app/api/webhooks/route.ts": "46594e21cf26c737f3fc05196eac1cb3ca22f08023e2992b8216f47550867950",
  "utils/supabase/admin.ts": "ebe4ae5b9954cdc38f6ecd8558d6bea05f64626394c372765c732f72d66e8dd3",
  "utils/stripe/config.ts": "3bd26a901a81239d0c3aba887324793f6cc9cad4a73a0cfa1c9a8be968af40e3",
  "utils/helpers.ts": "01aca39d4ff3321b65b967e02f7d0df00f41e6eaf065d08d0162ef0169cff50a",
  "types_db.ts": "a482869cd64c8cdee876e5a8ed757729c2dba2972d521e5519500c2618ed2600",
};

test("the code under investigation is the project's own, unchanged", () => {
  for (const [file, expected] of Object.entries(ORIGINALS)) {
    assert.equal(createHash("sha256").update(readFileSync(new URL(file, TARGET))).digest("hex"), expected, file);
  }
});

test("late events bring deleted products and prices back, and canceled subscriptions stay canceled", async () => {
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
  assert.deepEqual(report.unexercised, [], "the subscription rule was tested, and held");
});

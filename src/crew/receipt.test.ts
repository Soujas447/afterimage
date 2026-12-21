import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { describeReceipt, fileReceipt, repairReceipt } from "./receipt.ts";
import type { ReceiptInput } from "./receipt.ts";

const HEAD = "03fba1378685aaaa";

function input(overrides: Partial<ReceiptInput> = {}): ReceiptInput {
  return {
    investigationId: "finding-1",
    title: "a refund is paid twice",
    head: HEAD,
    branch: "afterimage/finding-1",
    repair: "verified",
    attempts: 2,
    results: {
      test: { commit: HEAD, status: "passed", summary: "all tests passed" },
      gate: { commit: HEAD, status: "passed", summary: "quality gate passed\nmore" },
      replay: { commit: HEAD, status: "passed", summary: "425 held-out histories held" },
    },
    secrets: { commit: HEAD, outcome: "clean", detail: "9 files scanned", blocking: 0 },
    generatedAt: "2026-12-21T03:00:00.000Z",
    evidenceFiles: ["diff.patch"],
    ledgerHashes: ["abc"],
    pullRequestUrl: "https://github.com/o/r/pull/2",
    ...overrides,
  };
}

test("four passing checks on the receipt's commit make a passing receipt", () => {
  const receipt = repairReceipt(input());
  assert.equal(receipt.status, "passed");
  assert.deepEqual(receipt.checks.map((check) => check.id), ["test", "secrets", "gate", "replay"]);
  assert.equal(receipt.checks[2]?.summary, "quality gate passed");
});

test("a check from an older commit does not count for this one", () => {
  const receipt = repairReceipt(input({ results: { test: { commit: "old", status: "passed", summary: "ok" } }, secrets: null }));
  assert.ok(receipt.checks.every((check) => check.status === "skipped"));
});

test("a blocking secret fails its check", () => {
  const receipt = repairReceipt(input({ secrets: { commit: HEAD, outcome: "findings", detail: "1 secret", blocking: 1 } }));
  assert.equal(receipt.checks.find((check) => check.id === "secrets")?.status, "failed");
  assert.equal(receipt.status, "failed");
});

test("filing the same repair twice keeps the first record", async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "receipt-")), "proof-receipts.json");
  const first = await fileReceipt(file, input());
  const second = await fileReceipt(file, input({ generatedAt: "2026-12-21T04:00:00.000Z" }));
  assert.equal(second.id, first.id);
  assert.equal(second.generatedAt, "2026-12-21T03:00:00.000Z");
  assert.equal(first.passed, true);
});

test("a check that did not run is named, never counted as passed", async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "receipt-")), "receipts.json");
  assert.equal(describeReceipt(await fileReceipt(file, input())), "passed, every check passed");
  const ungated = input({ investigationId: "other", secrets: null });
  assert.equal(describeReceipt(await fileReceipt(file, ungated)), "passed, but not run: secrets");
});

import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Ledger, verifyLedger } from "./ledger.ts";

const clock = () => new Date("2026-01-01T00:00:00.000Z");

function fresh(): { file: string; open: () => Ledger } {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "ledger-")), "ledger.jsonl");
  return { file, open: () => Ledger.open(file, { runId: "r1", clock }) };
}

test("records chain and verify", () => {
  const { file, open } = fresh();
  const ledger = open();
  ledger.append({ kind: "fact", message: "one" });
  ledger.append({ kind: "verdict", message: "two", data: { a: 1 } });
  assert.deepEqual(verifyLedger(file), { ok: true, records: 2, problems: [] });
});

test("reopening continues the chain", () => {
  const { file, open } = fresh();
  open().append({ kind: "fact", message: "one" });
  open().append({ kind: "fact", message: "two" });
  const result = verifyLedger(file);
  assert.equal(result.ok, true);
  assert.equal(result.records, 2);
});

test("an edited record is detected", () => {
  const { file, open } = fresh();
  const ledger = open();
  ledger.append({ kind: "fact", message: "one" });
  ledger.append({ kind: "fact", message: "two" });
  writeFileSync(file, readFileSync(file, "utf8").replace("one", "uno"));
  const result = verifyLedger(file);
  assert.equal(result.ok, false);
  assert.match(result.problems.join("\n"), /hash does not match/);
});

test("a deleted record is detected", () => {
  const { file, open } = fresh();
  const ledger = open();
  for (const message of ["a", "b", "c"]) ledger.append({ kind: "fact", message });
  const lines = readFileSync(file, "utf8").split("\n");
  writeFileSync(file, [lines[0], lines[2], ""].join("\n"));
  assert.equal(verifyLedger(file).ok, false);
});

test("a torn final line is dropped on reopen and the drop is recorded", () => {
  const { file, open } = fresh();
  open().append({ kind: "fact", message: "one" });
  appendFileSync(file, '{"seq":1,"at":"2026');
  assert.equal(verifyLedger(file).ok, false);
  const ledger = open();
  ledger.append({ kind: "fact", message: "after" });
  const result = verifyLedger(file);
  assert.equal(result.ok, true);
  assert.equal(result.records, 3);
  assert.match(readFileSync(file, "utf8"), /dropped a torn final line/);
});

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { LedgerRecord } from "../crew/ledger.ts";
import { readRun } from "../report/run.ts";
import { attemptsOf } from "./attempts.ts";

const VERIFIED_RUN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "runs", "2026-12-21T02-41-09-947Z");

test("the verified repair's attempts read back exactly as the run recorded them", () => {
  const attempts = attemptsOf(readRun(VERIFIED_RUN).records, "finding-28ebf0bd89ad");
  assert.deepEqual(
    attempts.map((a) => [a.n, a.commit.slice(0, 12), a.tests, a.gate, a.replay, a.replayDetail]),
    [
      [1, "cd83b61330d8", "passed", "passed", "failed", "ran 425 histories and found 7 problems"],
      [2, "03fba1378685", "passed", "passed", "passed", "ran 425 histories and found no problem"],
    ],
  );
});

function record(seq: number, message: string, investigationId = "inv"): LedgerRecord {
  return { seq, at: `2026-12-21T00:00:0${seq}.000Z`, runId: "r", investigationId, stage: null, role: null, kind: "fact", message, data: null, prev: "", hash: `h${seq}` };
}

test("a check for another commit is never moved onto the current attempt", () => {
  const attempts = attemptsOf(
    [
      record(1, "committed aaaaaaaaaaaa1111 on afterimage/inv"),
      record(2, "test passed for aaaaaaaaaaaa"),
      record(3, "gate failed for bbbbbbbbbbbb"),
      record(4, "test passed for aaaaaaaaaaaa", "other"),
    ],
    "inv",
  );
  assert.equal(attempts.length, 1);
  assert.deepEqual([attempts[0]?.tests, attempts[0]?.gate, attempts[0]?.replay], ["passed", "not run", "not run"]);
  assert.deepEqual(attempts[0]?.refs, ["h1", "h2"]);
});

test("checks before any commit are ignored", () => {
  assert.deepEqual(attemptsOf([record(1, "test passed for aaaaaaaaaaaa")], "inv"), []);
});

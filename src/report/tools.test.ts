import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { newCodeOf } from "./tools.ts";

function withGates(gates: Readonly<Record<string, unknown>>, body: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "afterimage-tools-"));
  try {
    for (const [id, gate] of Object.entries(gates)) {
      mkdirSync(path.join(dir, "evidence", id), { recursive: true });
      writeFileSync(path.join(dir, "evidence", id, "gate.json"), JSON.stringify(gate));
    }
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const measured = (lines: string, smells: string): unknown => ({
  status: "passed",
  measures: [
    { metric: "new_lines", value: lines },
    { metric: "new_code_smells", value: smells },
    { metric: "new_reliability_rating", value: "1" },
  ],
});

test("the new code of passing repairs is summed; failed and unmeasured gates are left out", () => {
  const gates = {
    a: measured("40", "0"),
    b: measured("12", "1"),
    c: { status: "failed", measures: [{ metric: "new_lines", value: "900" }] },
    d: { status: "passed", conditions: [], issues: [] },
  };
  withGates(gates, (dir) => {
    const newCode = newCodeOf(dir, ["a", "b", "c", "d", "missing"]);
    assert.equal(newCode.repairs, 2);
    assert.deepEqual(newCode.measures, [{ metric: "new_lines", value: "52" }, { metric: "new_code_smells", value: "1" }]);
  });
});

test("a run with no measured gate measures nothing", () => {
  withGates({}, (dir) => assert.deepEqual(newCodeOf(dir, ["a"]), { repairs: 0, measures: [] }));
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { addsRegressionTest, protectedChanges, repairStatus } from "./status.ts";
import type { StageResult } from "./types.ts";
import { compareRuns } from "./verify.ts";
import type { NeighbourhoodResult } from "./lab.ts";

const at = (status: StageResult["status"]): StageResult => ({ commit: "c1", status, summary: "" });
const base = { halted: null, head: "c1" } as const;

test("an unavailable gate never gives verified", () => {
  const results = { test: at("passed"), gate: at("unavailable"), replay: at("passed") };
  assert.equal(repairStatus({ ...base, results }), "replay-passed-gate-unavailable");
});

test("verified needs a passed gate and a passed replay", () => {
  const results = { test: at("passed"), gate: at("passed"), replay: at("passed") };
  assert.equal(repairStatus({ ...base, results }), "verified");
  assert.equal(repairStatus({ ...base, results: { ...results, replay: at("failed") } }), "replay-failed");
});

test("a result for an older commit is stale", () => {
  const stale = { commit: "c0", status: "passed", summary: "" } as const;
  assert.equal(repairStatus({ ...base, results: { test: stale } }), "applied");
});

test("deferral is not a failed repair", () => {
  assert.equal(repairStatus({ halted: "deferred", head: null, results: {} }), "deferred");
});

test("protected files and regression tests", () => {
  const files = [
    { status: "M", file: "targets/x/afterimage.target.ts" },
    { status: "M", file: "targets/x/a.test.ts" },
    { status: "A", file: "targets/x/b.test.ts" },
    { status: "M", file: "targets/x/afterimage.fakes.ts" },
    { status: "M", file: "targets/x/orders.ts" },
  ] as const;
  assert.deepEqual(protectedChanges(files).map((change) => change.file), [
    "targets/x/afterimage.target.ts",
    "targets/x/a.test.ts",
    "targets/x/afterimage.fakes.ts",
  ]);
  assert.equal(addsRegressionTest(files), true);
  assert.equal(addsRegressionTest(files.slice(0, 2)), false);
});

function run(violated: string[], diverged = false, nominal = "n"): NeighbourhoodResult {
  const results = [
    { key: "orig", violated, diverged, outcome: "o" },
    { key: "other", violated: [], diverged: false, outcome: "o2" },
  ];
  return { scenarios: [{ scenarioId: "s", nominal, results }] };
}

test("a repair that fixes only the minimal history fails held-out replay", () => {
  const baseline: NeighbourhoodResult = {
    scenarios: [
      {
        scenarioId: "s",
        nominal: "n",
        results: [
          { key: "orig", violated: ["inv"], diverged: false, outcome: "a" },
          { key: "held", violated: ["inv"], diverged: false, outcome: "b" },
        ],
      },
    ],
  };
  const patched: NeighbourhoodResult = {
    scenarios: [
      {
        scenarioId: "s",
        nominal: "n",
        results: [
          { key: "orig", violated: [], diverged: false, outcome: "a" },
          { key: "held", violated: ["inv"], diverged: false, outcome: "b" },
        ],
      },
    ],
  };
  const report = compareRuns(baseline, patched, { scenarioId: "s", key: "orig" }, "inv");
  assert.equal(report.passed, false);
  assert.equal(report.heldOut, 1);
  assert.match(report.failures.join("\n"), /still breaks inv/);
});

test("a real repair passes, and new breaks, divergence and nominal changes fail", () => {
  const baseline = run(["inv"]);
  assert.equal(compareRuns(baseline, run([]), { scenarioId: "s", key: "orig" }, "inv").passed, true);
  assert.equal(compareRuns(baseline, run(["other-inv"]), { scenarioId: "s", key: "orig" }, "inv").passed, false);
  assert.equal(compareRuns(run([]), run([], true), { scenarioId: "s", key: "orig" }, "inv").passed, false);
  assert.equal(compareRuns(baseline, run([], false, "changed"), { scenarioId: "s", key: "orig" }, "inv").passed, false);
});

test("a held-out divergence counts against a repair only when the repair changed how that history ends", () => {
  const heldOut = (diverged: boolean, outcome: string): NeighbourhoodResult => ({
    scenarios: [
      {
        scenarioId: "s",
        nominal: "n",
        results: [
          { key: "orig", violated: [], diverged: false, outcome: "o" },
          { key: "held", violated: [], diverged, outcome },
        ],
      },
    ],
  });
  const original = { scenarioId: "s", key: "orig" };
  const before = heldOut(false, "same");
  assert.equal(compareRuns(before, heldOut(true, "same"), original, "inv").passed, true);
  const changed = compareRuns(before, heldOut(true, "different"), original, "inv");
  assert.deepEqual(changed.failures, ["held-out history s held newly diverges from every valid ordering"]);
});

test("a replay that ran no held-out history fails", () => {
  const only: NeighbourhoodResult = {
    scenarios: [{ scenarioId: "s", nominal: "n", results: [{ key: "orig", violated: [], diverged: false, outcome: "a" }] }],
  };
  assert.equal(compareRuns(only, only, { scenarioId: "s", key: "orig" }, "inv").passed, false);
});

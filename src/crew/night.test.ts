import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { unavailableGate } from "./gate.ts";
import type { BranchGate } from "./gate.ts";
import { runNight } from "./night.ts";
import type { NightOptions } from "./night.ts";
import type { RunState } from "./store.ts";
import { TestDoubleRepairer } from "./testdouble.ts";
import { verifyLedger } from "./ledger.ts";

const TARGET = path.resolve("targets/storefront");

function options(runDir: string, now: { ms: number }, extra: Partial<NightOptions> = {}): NightOptions {
  return {
    target: TARGET,
    hours: 1,
    runDir,
    clock: () => new Date(now.ms),
    repairer: new TestDoubleRepairer("usage-limit"),
    gate: unavailableGate("test"),
    budgets: [10],
    intervalMs: 5 * 60 * 1000,
    sleep: async (ms) => {
      now.ms += ms;
    },
    revisionOf: async () => "rev-1",
    explore: async () => ({ findings: [], invariants: [], experiments: [], historiesRun: 0, skippedImpossible: 0, skippedUnsupported: 0, unexercised: ["never-run"] }),
    ...extra,
  };
}

test("a stale lock is taken over and recorded, heartbeats are rate limited, and the run closes at its deadline", async () => {
  const runDir = path.join(mkdtempSync(path.join(os.tmpdir(), "night-")), "run");
  const now = { ms: Date.parse("2026-01-01T00:00:00.000Z") };
  await runNight(options(runDir, now, { hours: 0.0001 }));
  writeFileSync(path.join(runDir, "night.lock"), "999999");
  const summary = await runNight(options(runDir, now, { hours: 2, isAlive: () => false, revisionOf: async () => "rev-1" }));
  const log = readFileSync(path.join(runDir, "night.log"), "utf8");
  assert.match(log, /took over a stale lock left by process 999999/);
  assert.match(log, /invariants never exercised/);
  const beats = log.split("\n").filter((line) => line.includes("heartbeat")).map((line) => Date.parse(line.slice(0, 24)));
  assert.ok(beats.length >= 2);
  for (let i = 1; i < beats.length; i++) assert.ok((beats[i] ?? 0) - (beats[i - 1] ?? 0) >= 15 * 60 * 1000);
  assert.match(log, /closing: the deadline passed/);
  assert.equal(existsSync(path.join(runDir, "night.lock")), false);
  assert.equal(verifyLedger(path.join(runDir, "ledger.jsonl")).ok, true);
  assert.ok(summary.closed.length > 0);
});

test("an idle run with verified repairs tries them together, and gives up after three failures", async () => {
  const runDir = path.join(mkdtempSync(path.join(os.tmpdir(), "night-")), "run");
  const now = { ms: Date.parse("2026-01-01T00:00:00.000Z") };
  await runNight(options(runDir, now, { hours: 0.0001 }));
  const file = path.join(runDir, "state.json");
  const state = JSON.parse(readFileSync(file, "utf8")) as RunState;
  for (const id of ["finding-a", "finding-b"]) {
    state.investigations[id] = {
      id, findingId: id, baseRevision: "rev-1", stage: "done", completedStages: [], repair: "verified", attempts: [], results: {},
      candidate: null, head: id, halted: null, deferredUntil: null, failures: 0, finished: true, checkpoint: null,
    };
  }
  writeFileSync(file, JSON.stringify(state));
  await runNight(options(runDir, now, { hours: 1 }));
  const failures = readFileSync(path.join(runDir, "night.log"), "utf8").match(/combining the repairs failed: /g);
  assert.equal(failures?.length, 3, "rev-1 is no revision of this repository, so no worktree can be made");
});

test("a live lock refuses a second run", async () => {
  const runDir = path.join(mkdtempSync(path.join(os.tmpdir(), "night-")), "run");
  const now = { ms: Date.parse("2026-01-01T00:00:00.000Z") };
  await runNight(options(runDir, now, { hours: 0.0001 }));
  writeFileSync(path.join(runDir, "night.lock"), "999999");
  await assert.rejects(runNight(options(runDir, now, { isAlive: () => true })), /in use by process 999999/);
});

test("the CLI and the crew proper never import the test double", () => {
  for (const file of ["src/cli.ts", "src/crew/night.ts", "src/crew/investigation.ts", "src/crew/tirion.ts", "src/crew/gate.ts"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /testdouble/, file);
  }
});

test("the auditor records main's own SonarQube gate after each round and at each heartbeat", async () => {
  const runDir = path.join(mkdtempSync(path.join(os.tmpdir(), "night-")), "run");
  const now = { ms: Date.parse("2026-01-01T00:00:00.000Z") };
  let reads = 0;
  const main: BranchGate = { status: "OK", branch: "main", revision: "dca3058aaaaaaaaa", analysisDate: "2026-12-21T05:00:00+0000", failing: [] };
  const gate = { ...unavailableGate("test"), baseStatus: async (): Promise<BranchGate> => { reads += 1; return main; } };
  await runNight(options(runDir, now, { hours: 0.5, gate }));
  const ledger = readFileSync(path.join(runDir, "ledger.jsonl"), "utf8");
  assert.match(ledger, /SonarQube gate on main: OK for dca3058aaaaa, analysed 2026-12-21T05:00:00\+0000/);
  assert.ok(reads >= 2, `read ${reads} times`);
});

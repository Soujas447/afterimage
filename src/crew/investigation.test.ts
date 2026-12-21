import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { GateResult, QualityGate } from "./gate.ts";
import { runInvestigation } from "./investigation.ts";
import { verifyLedger } from "./ledger.ts";
import { TestDoubleRepairer, createFixture, fixtureDeps, loadFinding } from "./testdouble.ts";
import type { DoubleMode } from "./testdouble.ts";
import type { Repairer } from "./tirion.ts";
import { headRevision } from "./worktree.ts";

const CHILD = fileURLToPath(new URL("./resume.fixture.ts", import.meta.url));

async function setup(): Promise<string> {
  const root = mkdtempSync(path.join(os.tmpdir(), "crew-"));
  await createFixture(root);
  return root;
}

async function investigate(root: string, mode: DoubleMode) {
  const repairer = new TestDoubleRepairer(mode);
  const deps = await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")));
  const result = await runInvestigation(deps, loadFinding(root));
  return { result, repairer, deps };
}

function startedCounts(root: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8").split("\n")) {
    if (line === "") continue;
    const record = JSON.parse(line) as { stage: string | null; message: string };
    if (record.message === "step started" && record.stage !== null) counts[record.stage] = (counts[record.stage] ?? 0) + 1;
  }
  return counts;
}

test("an unavailable gate never gives verified; a real fix is held-out replayed", async () => {
  const root = await setup();
  const { result, repairer } = await investigate(root, "fixes-the-cause");
  assert.equal(repairer.calls, 1);
  assert.notEqual(result.repair, "verified");
  assert.equal(result.repair, "replay-passed-gate-unavailable");
  const evidence = path.join(root, "run", "evidence", loadFinding(root).id);
  for (const name of ["finding.json", "brief.md", "diff.patch", "tirion.json", "tests.txt", "gate.json", "replay.json"]) {
    assert.ok(existsSync(path.join(evidence, name)), name);
  }
  assert.equal(verifyLedger(path.join(root, "run", "ledger.jsonl")).ok, true);
});

test("a repair that fixes only the minimal history fails held-out replay", async () => {
  const root = await setup();
  const { result } = await investigate(root, "fixes-only-the-minimal-history");
  assert.equal(result.repair, "replay-failed");
});

test("a usage limit defers the investigation instead of failing the repair", async () => {
  const root = await setup();
  const { result } = await investigate(root, "usage-limit");
  assert.equal(result.repair, "deferred");
  assert.equal(result.deferred, true);
});

test("a run killed with SIGKILL during delegate resumes without repeating a finished step", async () => {
  const root = await setup();
  const child = spawn(process.execPath, [CHILD, root], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  await new Promise<void>((resolve, reject) => {
    child.stdout.on("data", (chunk: Buffer) => chunk.toString().includes("DELEGATING") && resolve());
    child.on("error", reject);
    child.on("close", () => reject(new Error("the child ended before delegating")));
  });
  const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
  child.kill("SIGKILL");
  await closed;
  assert.deepEqual(startedCounts(root), { reproduce: 1, diagnose: 1, delegate: 1 });
  const { repairer } = await investigate(root, "fixes-the-cause");
  assert.equal(repairer.calls, 1);
  const counts = startedCounts(root);
  assert.equal(counts["reproduce"], 1);
  assert.equal(counts["diagnose"], 1);
  assert.equal(counts["delegate"], 2);
  assert.equal(counts["test"], 1);
  assert.ok(readdirSync(path.join(root, "worktrees")).length === 1);
  assert.equal(verifyLedger(path.join(root, "run", "ledger.jsonl")).ok, true);
});

test("a session that edited and then stopped on a refused command is judged by the checks, not discarded", async () => {
  const root = await setup();
  const { result, repairer } = await investigate(root, "fixes-then-permission-fail");
  assert.equal(repairer.calls, 1);
  assert.equal(result.repair, "replay-passed-gate-unavailable");
  const ledger = readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8");
  assert.match(ledger, /stopped early \(permission_fail/);
});

test("a session that stopped before editing is tried again with the reason", async () => {
  const root = await setup();
  const { result, repairer } = await investigate(root, "permission-fail-then-fixes");
  assert.equal(repairer.calls, 2);
  assert.equal(result.repair, "replay-passed-gate-unavailable");
  const brief = readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8");
  assert.match(brief, /without changing anything; trying again/);
});

test("a failed duplication gate reaches the repairer as advice that names the files", async () => {
  const root = await setup();
  const double = new TestDoubleRepairer("fixes-the-cause");
  const tasks: string[] = [];
  const repairer: Repairer = {
    repair: (request) => {
      tasks.push(request.task);
      return double.repair(request);
    },
  };
  const evidence = { pullRequestUrl: "https://github.com/o/r/pull/9", commit: "c", analysisDate: "2026-12-21T02:52:24+0000", dashboardUrl: "https://sonarcloud.io/x" };
  const condition = { metric: "new_duplicated_lines_density", status: "ERROR", actual: "37.0", threshold: "3" };
  const duplicated = { key: "d", rule: "new-duplicated-lines", severity: "MAJOR", message: "15 new lines here repeat code elsewhere in the change", component: "targets/storefront/src/handlers/refunds.test.ts", line: null };
  const answers: GateResult[] = [{ status: "failed", conditions: [condition], issues: [duplicated], evidence }];
  const gate: QualityGate = { check: () => Promise.resolve(answers.shift() ?? { status: "unavailable", reason: "test: no more answers" }) };
  const deps = { ...(await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")))), gate };
  await runInvestigation(deps, loadFinding(root));
  const retry = tasks[1] ?? "";
  assert.match(retry, /The previous attempt failed at: gate/);
  assert.match(retry, /new_duplicated_lines_density: 37\.0 \(threshold 3\): too much of the new code repeats other new code/);
  assert.match(retry, /refunds\.test\.ts/);
});

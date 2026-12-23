import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { GateResult, QualityGate } from "./gate.ts";
import { runInvestigation } from "./investigation.ts";
import { verifyLedger } from "./ledger.ts";
import { TestDoubleRepairer, createFixture, fixtureDeps, loadFinding } from "./testdouble.ts";
import type { DoubleMode } from "./testdouble.ts";
import type { Repairer, RepairRequest } from "./tirion.ts";
import type { SecretScan, TirionTools } from "./tirionTools.ts";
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

const PASSED_GATE: GateResult = {
  status: "passed",
  conditions: [],
  issues: [],
  evidence: { pullRequestUrl: "https://github.com/o/r/pull/7", commit: "c", analysisDate: "2026-12-21T02:52:24+0000", dashboardUrl: "https://sonarcloud.io/x" },
};

/** Stands in for Tirion's scanner and exporter, and remembers what it was asked. */
class FakeTools implements TirionTools {
  readonly exported: string[] = [];
  scans = 0;
  readonly #scan: SecretScan;

  constructor(scan: SecretScan) {
    this.#scan = scan;
  }

  scanSecrets(): Promise<SecretScan> {
    this.scans += 1;
    return Promise.resolve(this.#scan);
  }

  async exportSession(_workspace: string, sessionId: string, htmlFile: string): Promise<boolean> {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(htmlFile, `<html>${sessionId}</html>`);
    this.exported.push(path.basename(htmlFile));
    return true;
  }
}

const CLEAN: SecretScan = { outcome: "clean", findings: [], detail: "9 files scanned, no secret found" };

async function withTools(root: string, tools: TirionTools, gate: QualityGate, repairer: Repairer = new TestDoubleRepairer("fixes-the-cause")) {
  const deps = { ...(await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")))), gate, tools };
  return { deps, result: await runInvestigation(deps, loadFinding(root)) };
}

test("a verified repair keeps Tirion's transcript, a secret scan, an Omega trace and an Omega proof receipt", async () => {
  const root = await setup();
  const tools = new FakeTools(CLEAN);
  const { result } = await withTools(root, tools, { check: () => Promise.resolve(PASSED_GATE) });
  assert.equal(result.repair, "verified");
  const evidence = path.join(root, "run", "evidence", loadFinding(root).id);
  assert.deepEqual(tools.exported, ["tirion-session-1.html"]);
  assert.ok(existsSync(path.join(evidence, "secrets.json")));
  const trace = JSON.parse(readFileSync(path.join(root, "run", "traces", `${loadFinding(root).id}.json`), "utf8")) as unknown[];
  assert.ok(trace.length > 0);
  const receipts = JSON.parse(readFileSync(path.join(root, "run", "proof-receipts.json"), "utf8")) as unknown;
  const text = JSON.stringify(receipts);
  assert.match(text, /afterimage-repair/);
  assert.match(text, /"passed":true/);
  assert.match(text, /pull\/7/);
  assert.match(readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8"), /Omega proof receipt afterimage-/);
});

test("a secret in a file the repair touched fails the gate before anything is published", async () => {
  const root = await setup();
  const leak = { path: "targets/storefront/src/handlers/refunds.ts", line: 3, rule: "stripe-api-key", rspec: "S6732", name: "Stripe API Key" };
  const tools = new FakeTools({ outcome: "findings", findings: [leak], detail: "1 secret(s) found in 9 files scanned" });
  let published = 0;
  const gate: QualityGate = {
    check: () => {
      published += 1;
      return Promise.resolve(PASSED_GATE);
    },
  };
  const { result } = await withTools(root, tools, gate);
  assert.equal(published, 0);
  assert.equal(result.repair, "gate-failed");
  assert.ok(tools.scans >= 1);
  const saved = JSON.parse(readFileSync(path.join(root, "run", "evidence", loadFinding(root).id, "secrets.json"), "utf8")) as { blocking: unknown[] };
  assert.equal(saved.blocking.length, 1);
});

test("without a secret scan nothing is published, and a passing gate cannot make the repair verified", async () => {
  const root = await setup();
  let published = 0;
  const gate: QualityGate = {
    check: () => {
      published += 1;
      return Promise.resolve(PASSED_GATE);
    },
  };
  const { result } = await withTools(root, new FakeTools({ outcome: "unavailable", findings: [], detail: "no scanner" }), gate);
  assert.equal(published, 0);
  assert.equal(result.repair, "replay-passed-gate-unavailable");
});

test("a secret that was already in the base does not block the repair", async () => {
  const root = await setup();
  const old = { path: "targets/storefront/README.md", line: 1, rule: "stripe-api-key", rspec: "S6732", name: "Stripe API Key" };
  const tools = new FakeTools({ outcome: "findings", findings: [old], detail: "1 secret(s) found" });
  const { result } = await withTools(root, tools, { check: () => Promise.resolve(PASSED_GATE) });
  assert.equal(result.repair, "verified");
});

test("a retry continues the earlier Tirion session", async () => {
  const root = await setup();
  const double = new TestDoubleRepairer("fixes-only-the-minimal-history");
  const requests: RepairRequest[] = [];
  const repairer: Repairer = {
    repair: (request) => {
      requests.push(request);
      return double.repair(request);
    },
  };
  await withTools(root, new FakeTools(CLEAN), { check: () => Promise.resolve(PASSED_GATE) }, repairer);
  assert.ok(requests.length >= 2);
  assert.equal(requests[0]?.resumeSession, undefined);
  assert.equal(requests[1]?.resumeSession, "test-double");
});

test("a finding that an earlier repair already removes is not repaired again", async () => {
  const root = await setup();
  const repairer = new TestDoubleRepairer("fixes-the-cause");
  const { deps } = await withTools(root, new FakeTools(CLEAN), { check: () => Promise.resolve(PASSED_GATE) }, repairer);
  const first = loadFinding(root);
  const twin = { ...first, id: "finding-twin" };
  const result = await runInvestigation(deps, twin);
  assert.equal(repairer.calls, 1, "the twin never reached the repairer");
  assert.equal(result.repair, "covered");
  assert.equal(deps.store.state.investigations[twin.id]?.coveredBy, first.id);
  assert.match(readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8"), new RegExp(`the repair of ${first.id} \\([0-9a-f]{12}\\) already removes this finding`));
});

test("a repair that failed its checks does not count as removing another finding", async () => {
  const root = await setup();
  const repairer = new TestDoubleRepairer("fixes-only-duplicates");
  const { deps } = await withTools(root, new FakeTools(CLEAN), { check: () => Promise.resolve(PASSED_GATE) }, repairer);
  const twin = { ...loadFinding(root), id: "finding-twin" };
  await runInvestigation(deps, twin);
  assert.notEqual(deps.store.state.investigations[twin.id]?.repair, "covered");
});

/** A repairer that remembers every task it was handed, and on a retry tidies the regression test it added. */
function recording(tasks: string[]): Repairer {
  const double = new TestDoubleRepairer("fixes-the-cause");
  return {
    repair: async (request) => {
      tasks.push(request.task);
      const result = await double.repair(request);
      if (tasks.length > 1) appendFileSync(path.join(request.worktree, "targets", "storefront", "src", "refund-once.test.ts"), "// the useless assignment is gone\n");
      return result;
    },
  };
}

test("Omega memory keeps what a check said and gives it to the next night's repairer of the same target", async () => {
  const book = path.join(mkdtempSync(path.join(os.tmpdir(), "crew-lessons-")), "lessons.json");
  const sentBack: GateResult = { ...PASSED_GATE, status: "failed", issues: [{ key: "i", rule: "typescript:S1854", severity: "MAJOR", message: "Remove this useless assignment", component: "proj:src/a.ts", line: 4 }] };
  const answers: GateResult[] = [sentBack, PASSED_GATE];
  const gate: QualityGate = { check: () => Promise.resolve(answers.shift() ?? PASSED_GATE) };

  const first = await setup();
  const firstTasks: string[] = [];
  const firstDeps = { ...(await fixtureDeps(first, recording(firstTasks), await headRevision(path.join(first, "repo")))), gate, tools: new FakeTools(CLEAN), lessons: book };
  assert.equal((await runInvestigation(firstDeps, loadFinding(first))).repair, "verified");
  assert.doesNotMatch(firstTasks[0] ?? "", /Omega memory/);
  const firstLedger = readFileSync(path.join(first, "run", "ledger.jsonl"), "utf8");
  assert.match(firstLedger, /Omega memory recalled 0 lesson\(s\)/);
  assert.match(firstLedger, /Omega memory kept lesson [0-9a-f]{12}: gate sent attempt 1 back: quality gate failed/);
  assert.match(firstLedger, /Omega memory kept lesson [0-9a-f]{12}: the repair was verified after 2 attempt\(s\); it changed /);

  const second = await setup();
  const secondTasks: string[] = [];
  const secondDeps = { ...(await fixtureDeps(second, recording(secondTasks), await headRevision(path.join(second, "repo")))), gate, tools: new FakeTools(CLEAN), lessons: book };
  assert.equal((await runInvestigation(secondDeps, loadFinding(second))).repair, "verified");
  const task = secondTasks[0] ?? "";
  assert.match(task, /## Lessons from earlier repairs of this system \(Omega memory\)/);
  assert.match(task, /gate sent attempt 1 back: quality gate failed, with 1 open issues to fix/);
  assert.match(task, /Remove this useless assignment/);
  assert.match(readFileSync(path.join(second, "run", "ledger.jsonl"), "utf8"), /Omega memory recalled 2 lesson\(s\) from earlier repairs of /);
});

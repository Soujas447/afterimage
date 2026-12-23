import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { combineIsDue, combineRepairs } from "./combine.ts";
import type { GateResult, QualityGate } from "./gate.ts";
import { runInvestigation } from "./investigation.ts";
import type { InvestigationDeps } from "./investigation.ts";
import { verifyLedger } from "./ledger.ts";
import { buildReport } from "../report/report.ts";
import { readRun } from "../report/run.ts";
import type { Repairer, RepairRequest, RepairResult } from "./tirion.ts";
import { TestDoubleRepairer, createFixture, fixtureDeps, loadFinding } from "./testdouble.ts";
import { commit, ensureWorktree, headRevision } from "./worktree.ts";

const HANDLERS = "targets/storefront/src/handlers";

/** A gate that passes whatever it is given and remembers the titles. TEST DOUBLE. */
class PassingGate implements QualityGate {
  readonly titles: string[] = [];

  async check(input: { readonly title: string }): Promise<GateResult> {
    this.titles.push(input.title);
    const evidence = { pullRequestUrl: "https://example.test/pull/9", commit: "c", analysisDate: "d", dashboardUrl: "u" };
    return { status: "passed", conditions: [], issues: [], evidence };
  }
}

/** One repair verified by the real pipeline. Others are added by `alsoVerified`. */
async function oneVerified(): Promise<{ deps: InvestigationDeps; gate: PassingGate; root: string }> {
  const root = mkdtempSync(path.join(os.tmpdir(), "combine-"));
  await createFixture(root);
  const gate = new PassingGate();
  const revision = await headRevision(path.join(root, "repo"));
  const deps = { ...(await fixtureDeps(root, new TestDoubleRepairer("fixes-the-cause"), revision)), gate };
  assert.equal((await runInvestigation(deps, loadFinding(root))).repair, "verified");
  return { deps, gate, root };
}

/** Adds a second repair to the run's state: `change` applied to one file, on a branch of its own. */
async function alsoVerified(deps: InvestigationDeps, id: string, file: string, change: (text: string) => string): Promise<void> {
  const worktree = await ensureWorktree({ repoRoot: deps.repoRoot, worktreesDir: deps.worktreesDir, investigationId: id, base: deps.targetRevision });
  const target = path.join(worktree.path, file);
  writeFileSync(target, change(readFileSync(target, "utf8")));
  const head = await commit(worktree, id);
  deps.store.update((state) => {
    const [first] = Object.values(state.investigations);
    if (first !== undefined) state.investigations[id] = { ...structuredClone(first), id, head };
  });
}

/** A merger that appends a line to one file, or changes nothing. TEST DOUBLE. */
class LineMerger implements Repairer {
  readonly tasks: string[] = [];
  readonly #line: string | null;

  constructor(line: string | null) {
    this.#line = line;
  }

  async repair(request: RepairRequest): Promise<RepairResult> {
    this.tasks.push(request.task);
    if (this.#line !== null) {
      const file = path.join(request.worktree, HANDLERS, "refunds.ts");
      writeFileSync(file, `${readFileSync(file, "utf8")}${this.#line}\n`);
    }
    return { status: "completed", sessionId: null, outcome: "completed", exitClassification: "", finalText: "", usage: null, exitCode: 0 };
  }
}

function ledgerText(deps: InvestigationDeps): string {
  return readFileSync(path.join(deps.runDir, "ledger.jsonl"), "utf8");
}

test("verified repairs are merged, checked together and get one pull request and one receipt", async () => {
  const { deps, gate } = await oneVerified();
  assert.equal(combineIsDue(deps), false, "one repair has nothing to be combined with");
  await alsoVerified(deps, "finding-b", "targets/storefront/README.md", (text) => `${text}\nNote.\n`);
  await alsoVerified(deps, "finding-c", `${HANDLERS}/refunds.ts`, (text) => text.replace("    gateways.payments.refund(orderId, amount);", "    // changed elsewhere"));
  assert.equal(combineIsDue(deps), true);

  const combined = await combineRepairs(deps);
  assert.equal(combined.repair, "verified");
  assert.deepEqual(combined.included, [loadFinding(path.dirname(deps.runDir)).id, "finding-b"]);
  assert.deepEqual(combined.leftOut, [{ id: "finding-c", conflicts: [`${HANDLERS}/refunds.ts`] }]);
  assert.equal(combined.pullRequestUrl, "https://example.test/pull/9");
  assert.equal(gate.titles.at(-1), "AFTERIMAGE: 2 verified repairs, checked together");
  assert.equal(combineIsDue(deps), false, "the same set is not combined twice");

  const { together } = buildReport(readRun(deps.runDir));
  assert.equal(together.length, 3);
  assert.match(together[0]?.text ?? "", /^2 verified repairs on one branch: .*tests passed, SonarQube passed, held-out replay passed/);
  assert.match(together[2]?.text ?? "", /^Left out because it conflicts in .*refunds\.ts/);
  assert.ok(together.every((claim) => claim.refs.length === 1));

  const receipts = readFileSync(path.join(deps.runDir, "proof-receipts.json"), "utf8");
  assert.match(receipts, new RegExp(`afterimage-combined-${combined.head.slice(0, 12)}`));
  assert.match(ledgerText(deps), /explored the repaired service: \d+ histories, 0 confirmed faults left, 0 of them new/);
  assert.equal(verifyLedger(path.join(deps.runDir, "ledger.jsonl")).ok, true);
});

test("two repairs that name their new test file alike are both kept, unchanged", async () => {
  const { deps } = await oneVerified();
  const mine = "targets/storefront/src/refund-once.test.ts";
  await alsoVerified(deps, "finding-b", "targets/storefront/README.md", (text) => `${text}\nNote.\n`);
  const other = path.join(deps.worktreesDir, "finding-b");
  writeFileSync(path.join(other, mine), 'import { test } from "node:test";\ntest("the other repair", () => undefined);\n');
  const worktree = await ensureWorktree({ repoRoot: deps.repoRoot, worktreesDir: deps.worktreesDir, investigationId: "finding-b", base: deps.targetRevision });
  const head = await commit(worktree, "test of the same name");
  deps.store.update((state) => {
    const inv = state.investigations["finding-b"];
    if (inv !== undefined) inv.head = head;
  });

  const combined = await combineRepairs(deps);
  assert.deepEqual(combined.leftOut, []);
  assert.equal(combined.included.length, 2);
  const output = readFileSync(path.join(deps.runDir, "evidence", "combined", "tests.txt"), "utf8");
  assert.match(output, /regression placeholder/);
  assert.match(output, /the other repair/);
  assert.match(readFileSync(path.join(deps.runDir, "evidence", "combined", "diff.patch"), "utf8"), /refund-once\.finding-b\.test\.ts/);
});

test("a combination that breaks the tests is not published", async () => {
  const { deps, gate } = await oneVerified();
  await alsoVerified(deps, "finding-b", `${HANDLERS}/orders.ts`, (text) => text.replace('"order-confirmation"', '"wrong-template"').replace("gateways.payments.charge(orderId, amount);", ""));
  const published = gate.titles.length;
  const combined = await combineRepairs(deps);
  assert.equal(combined.repair, "tests-failed");
  assert.equal(combined.results.gate, undefined);
  assert.equal(combined.pullRequestUrl, null);
  assert.equal(gate.titles.length, published);
});

test("a repair git cannot merge goes to the merger, and the branch is checked with it", async () => {
  const { deps } = await oneVerified();
  await alsoVerified(deps, "finding-c", `${HANDLERS}/refunds.ts`, (text) => text.replace("    gateways.payments.refund(orderId, amount);", "    // changed elsewhere"));
  const merger = new LineMerger("// both repairs hold");
  const combined = await combineRepairs({ ...deps, merger });
  assert.deepEqual(combined.leftOut, []);
  assert.deepEqual(combined.reapplied, ["finding-c"]);
  assert.equal(combined.included.length, 2);
  assert.equal(combined.repair, "verified");
  assert.match(merger.tasks[0] ?? "", /changes the same lines/);
  assert.match(merger.tasks[0] ?? "", /\/\/ changed elsewhere/, "the brief carries the other repair's change");
  assert.match(ledgerText(deps), /the merger reapplied finding-c onto the combined branch at [0-9a-f]{12}/);
  assert.match(readFileSync(path.join(deps.runDir, "evidence", "combined", "diff.patch"), "utf8"), /both repairs hold/);
  const { together } = buildReport(readRun(deps.runDir));
  assert.ok(together.some((claim) => /^Merged by Tirion because git could not: /.test(claim.text) && claim.refs.length === 1));
});

test("a merger that changes nothing leaves the repair out, named", async () => {
  const { deps } = await oneVerified();
  await alsoVerified(deps, "finding-c", `${HANDLERS}/refunds.ts`, (text) => text.replace("    gateways.payments.refund(orderId, amount);", "    // changed elsewhere"));
  const combined = await combineRepairs({ ...deps, merger: new LineMerger(null) });
  assert.deepEqual(combined.reapplied, []);
  assert.deepEqual(combined.leftOut, [{ id: "finding-c", conflicts: [`${HANDLERS}/refunds.ts`] }]);
  assert.match(ledgerText(deps), /the merger could not reapply finding-c: nothing usable changed/);
});

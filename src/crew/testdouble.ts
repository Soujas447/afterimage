/**
 * TEST DOUBLES for the crew's tests. Nothing in `src/cli.ts` or the crew proper imports this file:
 * the real repairer is Tirion, and a stand-in must never be reachable from the command line.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { investigateAll } from "../lab/index.ts";
import type { Finding, RepoModel } from "../model/types.ts";
import adapter from "../../targets/storefront/afterimage.target.ts";
import { unavailableGate } from "./gate.ts";
import type { InvestigationDeps } from "./investigation.ts";
import { Ledger } from "./ledger.ts";
import { Crew } from "./mailbox.ts";
import { RunStore, newRunState } from "./store.ts";
import type { Repairer, RepairRequest, RepairResult } from "./tirion.ts";
import { git } from "./worktree.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAIN = path.resolve(HERE, "..", "..");
const REFUND_CALL = "    gateways.payments.refund(orderId, amount);\n    store.refunds.save(refund);";
/** Saves the refund first, then calls the gateway only when the refund was not known before. */
const CAUSE_FIX = [
  "    const alreadySent = store.refunds.get(refundId) !== undefined;",
  "    store.refunds.save(refund);",
  "    if (!alreadySent) gateways.payments.refund(orderId, amount);",
].join("\n");
const MINIMAL_ONLY_FIX = [
  '    if (store.refunds.get(refundId)?.status !== "requested") gateways.payments.refund(orderId, amount);',
  "    store.refunds.save(refund);",
].join("\n");
/** Right for every duplicate, wrong when the handler stops between the gateway call and the save. */
const DUPLICATES_ONLY_FIX = [
  "    if (store.refunds.get(refundId) === undefined) gateways.payments.refund(orderId, amount);",
  "    store.refunds.save(refund);",
].join("\n");
const REGRESSION_TEST =
  'import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("regression placeholder", () => assert.ok(true));\n';
const CLOCK = () => new Date("2026-01-01T00:00:00.000Z");

export type DoubleMode =
  | "fixes-the-cause"
  | "fixes-only-the-minimal-history"
  | "fixes-only-duplicates"
  | "hangs"
  | "usage-limit"
  /** Edits correctly, then a refused command ends the session: what the first live run showed. */
  | "fixes-then-permission-fail"
  /** A refused command ends the first session before any edit; the second fixes the cause. */
  | "permission-fail-then-fixes";

const PARTIAL_FIXES: Partial<Record<DoubleMode, string>> = {
  "fixes-only-the-minimal-history": MINIMAL_ONLY_FIX,
  "fixes-only-duplicates": DUPLICATES_ONLY_FIX,
};

/** A stand-in for Tirion that edits the storefront refund handler in a worktree. TEST DOUBLE. */
export class TestDoubleRepairer implements Repairer {
  calls = 0;
  readonly #mode: DoubleMode;
  readonly #onHang: () => void;

  constructor(mode: DoubleMode, onHang: () => void = () => undefined) {
    this.#mode = mode;
    this.#onHang = onHang;
  }

  async repair(request: RepairRequest): Promise<RepairResult> {
    this.calls += 1;
    const done = (status: RepairResult["status"]): RepairResult => ({
      status, sessionId: "test-double", outcome: status, exitClassification: "", finalText: "test double", usage: null, exitCode: 0,
    });
    const refused: RepairResult = { ...done("failed"), outcome: "failed", exitClassification: "permission_fail", exitCode: 1 };
    if (this.#mode === "usage-limit") return { ...done("deferred"), exitCode: 75 };
    if (this.#mode === "permission-fail-then-fixes" && this.calls === 1) return refused;
    if (this.#mode === "hangs") {
      this.#onHang();
      await new Promise<never>(() => undefined);
    }
    const handler = path.join(request.worktree, "targets", "storefront", "src", "handlers", "refunds.ts");
    const fix = PARTIAL_FIXES[this.#mode] ?? CAUSE_FIX;
    const source = readFileSync(handler, "utf8").replaceAll("\r\n", "\n");
    if (source.includes(fix)) return done("completed");
    if (!source.includes(REFUND_CALL)) throw new Error("the refund handler no longer looks as the test double expects");
    writeFileSync(handler, source.replace(REFUND_CALL, fix));
    writeFileSync(path.join(path.dirname(handler), "..", "refund-once.test.ts"), REGRESSION_TEST);
    return this.#mode === "fixes-then-permission-fail" ? refused : done("completed");
  }
}

const STUB_MODEL: RepoModel = { root: "", handlers: [], invariants: [], filesScanned: 0 };

/** A throwaway git repository holding a copy of the storefront target, and the double-refund finding. */
export async function createFixture(root: string): Promise<Finding> {
  mkdirSync(path.join(root, "repo", "src", "model"), { recursive: true });
  cpSync(path.join(MAIN, "targets", "storefront"), path.join(root, "repo", "targets", "storefront"), {
    recursive: true,
    filter: (source) => !source.includes("node_modules"),
  });
  cpSync(path.join(MAIN, "src", "model", "types.ts"), path.join(root, "repo", "src", "model", "types.ts"));
  const repo = path.join(root, "repo");
  await git(repo, ["init", "-b", "main"]);
  await git(repo, ["add", "-A"]);
  await git(repo, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture"]);
  const report = await investigateAll(adapter, { invariants: adapter.statedInvariants, budget: 120 });
  const finding = report.findings.find((item) => item.invariantId === "refund-once-per-order");
  if (finding === undefined) throw new Error("the storefront shows no double refund");
  writeFileSync(path.join(root, "finding.json"), JSON.stringify(finding));
  return finding;
}

export function loadFinding(root: string): Finding {
  return JSON.parse(readFileSync(path.join(root, "finding.json"), "utf8")) as Finding;
}

/** Dependencies for an investigation in `root`; reopening the same root continues the same run. */
export async function fixtureDeps(root: string, repairer: Repairer, revision: string): Promise<InvestigationDeps> {
  const runDir = path.join(root, "run");
  mkdirSync(runDir, { recursive: true });
  const statePath = path.join(runDir, "state.json");
  const fresh = newRunState({ runId: "run", target: "targets/storefront", targetRevision: revision, started: CLOCK().toISOString(), deadline: CLOCK().toISOString() });
  const store = existsSync(statePath)
    ? RunStore.load(statePath)
    : RunStore.create(statePath, { ...fresh, invariants: [...adapter.statedInvariants] });
  const crew = new Crew(path.join(runDir, "mailbox.json"), "run", CLOCK);
  await crew.open("fixture");
  return {
    runDir,
    store,
    ledger: Ledger.open(path.join(runDir, "ledger.jsonl"), { runId: "run", clock: CLOCK }),
    crew,
    repairer,
    gate: unavailableGate("test double: no quality gate"),
    clock: CLOCK,
    model: STUB_MODEL,
    repoRoot: path.join(root, "repo"),
    targetDir: "targets/storefront",
    worktreesDir: path.join(root, "worktrees"),
    targetRevision: revision,
    replayBudget: 120,
    repairTimeoutSeconds: 60,
  };
}

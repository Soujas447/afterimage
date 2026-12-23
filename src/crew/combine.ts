import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../model/types.ts";
import type { GateResult } from "./gate.ts";
import { describeGate, gateStageStatus, runNodeTests } from "./investigation.ts";
import type { InvestigationDeps } from "./investigation.ts";
import { runLab } from "./lab.ts";
import { reapply } from "./merger.ts";
import { describeReceipt, fileReceipt } from "./receipt.ts";
import type { SecretsVerdict } from "./receipt.ts";
import { repairStatus } from "./status.ts";
import { writeFileAtomic, writeJsonAtomic } from "./store.ts";
import type { CombinedRepair, LeftOut } from "./store.ts";
import { findingsIn, scanOfChange } from "./tirionTools.ts";
import type { InvestigationState, JsonValue, RecordKind, StageResult } from "./types.ts";
import { replayHeldOut } from "./verify.ts";
import type { ReplayReport } from "./verify.ts";
import { changedFiles, diff, ensureWorktree, headRevision, mergeCommit, resetToBase } from "./worktree.ts";
import type { Worktree } from "./worktree.ts";

/** Names the combined repair where an investigation id would stand: branch, evidence folder, ledger, receipt. */
export const COMBINED = "combined";
/** Fewer repairs than this have nothing to be combined with. */
const MIN_REPAIRS = 2;

type Repair = InvestigationState & { readonly head: string };

function verifiedRepairs(deps: InvestigationDeps): Repair[] {
  return Object.values(deps.store.state.investigations).filter(
    (inv): inv is Repair => inv.finished && inv.repair === "verified" && inv.head !== null && inv.baseRevision === deps.targetRevision,
  );
}

/** Identifies a set of repairs at a revision, so the same set is never combined twice. */
function signatureOf(revision: string, repairs: readonly Repair[]): string {
  return [revision, ...repairs.map((repair) => repair.head).sort((a, b) => a.localeCompare(b))].join(" ");
}

/** True when there are verified repairs that have not been tried together yet. */
export function combineIsDue(deps: InvestigationDeps): boolean {
  const repairs = verifiedRepairs(deps);
  return repairs.length >= MIN_REPAIRS && deps.store.state.combined?.signature !== signatureOf(deps.targetRevision, repairs);
}

/**
 * Puts every verified repair on one branch and judges the result as strictly as a single repair.
 * Repairs that hold alone can still disagree, and a fault can hide behind another one.
 */
class Combination {
  readonly #deps: InvestigationDeps;
  readonly #worktree: Worktree;
  readonly #refs: string[] = [];

  constructor(deps: InvestigationDeps, worktree: Worktree) {
    this.#deps = deps;
    this.#worktree = worktree;
  }

  #log(kind: RecordKind, message: string, investigationId: string = COMBINED, data?: Record<string, JsonValue>): void {
    this.#refs.push(this.#deps.ledger.append({ kind, message, investigationId, stage: "combine", role: "verifier", ...(data === undefined ? {} : { data }) }).hash);
  }

  #title(repair: Repair): string {
    return this.#deps.store.state.findings[repair.findingId]?.title ?? repair.id;
  }

  /**
   * Git could not merge this repair. The merger, a Tirion session, applies it on top of the branch;
   * the checks below judge the result as they judge any change. Without a merger it stays left out.
   */
  async #reapply(repair: Repair, conflicts: readonly string[], included: readonly Repair[]): Promise<boolean> {
    const { merger } = this.#deps;
    if (merger === undefined) return false;
    this.#log("system", `${repair.id} conflicts in ${conflicts.join(", ")}; handing both repairs to the merger`);
    const done = await reapply({
      merger,
      worktree: this.#worktree,
      revision: repair.head,
      brief: { targetDir: this.#deps.targetDir, holds: included.map((item) => this.#title(item)), title: this.#title(repair), conflicts },
      message: `Reapply the repair of ${repair.id} onto the combined branch`,
      timeoutSeconds: this.#deps.repairTimeoutSeconds,
    });
    const { result } = done;
    this.#log("fact", `merger ${result.status}: ${result.outcome}`, COMBINED, { sessionId: result.sessionId, exitCode: result.exitCode, usage: result.usage });
    await this.#exportTranscript(`merge-session-${repair.id}.html`, result.sessionId);
    if (done.restored.length > 0) this.#log("fact", `restored files the brief forbids touching: ${done.restored.join(", ")}`);
    if (done.commit === null) {
      this.#log("fact", `the merger could not reapply ${repair.id}: nothing usable changed`);
      return false;
    }
    this.#log("fact", `the merger reapplied ${repair.id} onto the combined branch at ${done.commit.slice(0, 12)}`);
    return true;
  }

  async #exportTranscript(name: string, sessionId: string | null): Promise<void> {
    const { tools } = this.#deps;
    if (tools === undefined || sessionId === null) return;
    const saved = await tools.exportSession(this.#worktree.path, sessionId, this.#evidence(name));
    this.#log("fact", saved ? `Tirion's transcript of session ${sessionId} saved as ${name}` : `Tirion could not export session ${sessionId}`);
  }

  #evidence(name: string): string {
    return path.join(this.#deps.runDir, "evidence", COMBINED, name);
  }

  #targetFile(root: string): string {
    return path.join(root, this.#deps.targetDir, "afterimage.target.ts");
  }

  /**
   * Merges the repairs one by one. A repair that conflicts with those before it goes to the merger;
   * if there is none, or it cannot reapply it, the repair is left out, and named.
   */
  async #merge(repairs: readonly Repair[]): Promise<{ included: Repair[]; leftOut: LeftOut[]; reapplied: string[] }> {
    await resetToBase(this.#worktree);
    const included: Repair[] = [];
    const leftOut: LeftOut[] = [];
    const reapplied: string[] = [];
    for (const repair of repairs) {
      const conflicts = await mergeCommit(this.#worktree, { revision: repair.head, message: `Merge the repair of ${repair.id}`, label: repair.id });
      if (conflicts.length > 0 && (await this.#reapply(repair, conflicts, included))) reapplied.push(repair.id);
      else if (conflicts.length > 0) {
        leftOut.push({ id: repair.id, conflicts });
        this.#log("fact", `left out ${repair.id}: it conflicts in ${conflicts.join(", ")}`);
        continue;
      }
      included.push(repair);
    }
    return { included, leftOut, reapplied };
  }

  /** Findings that a repair here was said to remove too: their replays must hold on this branch as well. */
  #coveredBy(included: readonly Repair[]): InvestigationState[] {
    const ids = new Set(included.map((repair) => repair.id));
    return Object.values(this.#deps.store.state.investigations).filter((inv) => inv.repair === "covered" && inv.coveredBy !== undefined && ids.has(inv.coveredBy));
  }

  async #test(head: string): Promise<StageResult> {
    const run = await runNodeTests(this.#worktree, this.#deps.targetDir);
    writeFileAtomic(this.#evidence("tests.txt"), run.output);
    return run.code === 0
      ? { commit: head, status: "passed", summary: "all tests passed, every repair's regression test included" }
      : { commit: head, status: "failed", summary: `tests failed with exit code ${run.code}` };
  }

  async #scan(head: string): Promise<SecretsVerdict | null> {
    const { tools } = this.#deps;
    if (tools === undefined) return null;
    const files = (await changedFiles(this.#worktree)).map((change) => change.file);
    const scan = scanOfChange(await tools.scanSecrets(this.#worktree.path), files);
    const blocking = findingsIn(scan, files);
    writeJsonAtomic(this.#evidence("secrets.json"), { commit: head, ...scan, blocking });
    this.#log("fact", `secret scan ${scan.outcome} for ${head.slice(0, 12)}: ${scan.detail}`);
    return { commit: head, outcome: scan.outcome, detail: scan.detail, blocking: blocking.length };
  }

  async #gate(count: number): Promise<GateResult> {
    const title = `AFTERIMAGE: ${count} verified repairs, checked together`;
    const result = await this.#deps.gate.check({ worktree: this.#worktree, investigationId: COMBINED, title });
    writeJsonAtomic(this.#evidence("gate.json"), result);
    return result;
  }

  #replayOne(repair: InvestigationState, finding: Finding): Promise<ReplayReport> {
    if (repair.candidate === null) throw new Error(`${repair.id} was never reproduced`);
    return replayHeldOut({
      baselineFile: this.#targetFile(this.#deps.repoRoot),
      patchedFile: this.#targetFile(this.#worktree.path),
      invariants: this.#deps.store.state.invariants,
      scenarioId: finding.minimal.scenarioId,
      candidate: repair.candidate,
      invariantId: finding.invariantId,
      budget: this.#deps.replayBudget,
    });
  }

  /** Every finding's own replay, the covered ones' included, must still hold with all the other repairs in place. */
  async #replay(head: string, repairs: readonly InvestigationState[]): Promise<StageResult> {
    const reports: (ReplayReport & { readonly id: string })[] = [];
    for (const repair of repairs) {
      const finding = this.#deps.store.state.findings[repair.findingId];
      if (finding === undefined) throw new Error(`no finding for ${repair.id}`);
      reports.push({ id: repair.id, ...(await this.#replayOne(repair, finding)) });
    }
    writeJsonAtomic(this.#evidence("replay.json"), reports);
    const histories = reports.reduce((sum, report) => sum + report.heldOut, 0);
    const failed = reports.filter((report) => !report.passed).map((report) => report.id);
    return failed.length === 0
      ? { commit: head, status: "passed", summary: `${reports.length} replays held over ${histories} held-out histories` }
      : { commit: head, status: "failed", summary: `the replays of ${failed.join(", ")} no longer hold with the other repairs in place` };
  }

  /** Explores the repaired service again. Returns the confirmed faults that the original service did not show. */
  async #explore(): Promise<Finding[]> {
    const { model, replayBudget, store } = this.#deps;
    const result = await runLab<"explore">({
      command: "explore",
      targetFile: this.#targetFile(this.#worktree.path),
      inferred: model.invariants,
      budget: replayBudget,
    });
    const confirmed = result.findings.filter((finding) => finding.verdict === "confirmed");
    const surfaced = confirmed.filter((finding) => store.state.findings[finding.id] === undefined);
    this.#log("fact", `explored the repaired service: ${result.historiesRun} histories, ${confirmed.length} confirmed faults left, ${surfaced.length} of them new`);
    return surfaced;
  }

  #surface(findings: readonly Finding[]): void {
    this.#deps.store.update((state) => {
      for (const finding of findings) state.findings[finding.id] = finding;
    });
    for (const finding of findings) {
      this.#log("verdict", `confirmed only once the other faults were repaired, left for a person: ${finding.title}`, finding.id);
    }
  }

  async run(repairs: readonly Repair[]): Promise<CombinedRepair> {
    mkdirSync(path.dirname(this.#evidence("tests.txt")), { recursive: true });
    const { included, leftOut, reapplied } = await this.#merge(repairs);
    const head = await headRevision(this.#worktree.path);
    this.#log("fact", `combined ${included.length} of ${repairs.length} verified repairs at ${head.slice(0, 12)}`);
    writeFileAtomic(this.#evidence("diff.patch"), await diff(this.#worktree));
    const results: InvestigationState["results"] = { test: await this.#test(head), replay: await this.#replay(head, [...included, ...this.#coveredBy(included)]) };
    const secrets = await this.#scan(head);
    let pullRequestUrl: string | null = null;
    if (results.test?.status === "passed" && results.replay?.status === "passed") {
      results.gate = await this.#judge(head, included.length, secrets, (url) => (pullRequestUrl = url));
    }
    for (const stage of ["test", "replay", "gate"] as const) {
      if (results[stage] !== undefined) this.#log("fact", `${stage} ${results[stage].status} for ${head.slice(0, 12)}: ${results[stage].summary.split("\n")[0]}`);
    }
    const surfaced = await this.#explore();
    this.#surface(surfaced);
    const repair = repairStatus({ halted: null, head, results });
    this.#log("verdict", `combined repair ${repair}`);
    const combined: CombinedRepair = {
      signature: signatureOf(this.#deps.targetRevision, repairs),
      head,
      branch: this.#worktree.branch,
      included: included.map((item) => item.id),
      leftOut,
      reapplied,
      results,
      repair,
      surfaced: surfaced.map((finding) => finding.id),
      pullRequestUrl,
    };
    await this.#receipt(combined, secrets);
    return combined;
  }

  /** The gate publishes the branch, so a secret, or a scan that did not run, stops it first. */
  async #judge(head: string, count: number, secrets: SecretsVerdict | null, onUrl: (url: string) => void): Promise<StageResult> {
    if ((secrets?.blocking ?? 0) > 0) return { commit: head, status: "failed", summary: "the combined change holds a secret, so it was not published" };
    if (secrets?.outcome === "unavailable") return { commit: head, status: "unavailable", summary: `not published, because the secret scan did not run: ${secrets.detail}` };
    const result = await this.#gate(count);
    if (result.status !== "unavailable") onUrl(result.evidence.pullRequestUrl);
    return { commit: head, status: gateStageStatus(result), summary: describeGate(result) };
  }

  async #receipt(combined: CombinedRepair, secrets: SecretsVerdict | null): Promise<void> {
    const record = await fileReceipt(path.join(this.#deps.runDir, "proof-receipts.json"), {
      investigationId: COMBINED,
      title: `${combined.included.length} verified repairs, checked together`,
      head: combined.head,
      branch: combined.branch,
      repair: combined.repair,
      attempts: 1,
      results: combined.results,
      secrets,
      generatedAt: this.#deps.clock().toISOString(),
      evidenceFiles: readdirSync(path.dirname(this.#evidence("tests.txt"))).sort((a, b) => a.localeCompare(b)),
      ledgerHashes: [...this.#refs],
      pullRequestUrl: combined.pullRequestUrl,
    });
    this.#log("fact", `Omega proof receipt ${record.id} filed: ${describeReceipt(record)}`);
  }

  get refs(): readonly string[] {
    return this.#refs;
  }
}

/** Combines every verified repair, judges the result, saves it in the run's state and hands it over. */
export async function combineRepairs(deps: InvestigationDeps): Promise<CombinedRepair> {
  const repairs = verifiedRepairs(deps);
  const { id } = await deps.crew.send({
    investigationId: COMBINED,
    stage: `combine-${repairs.length}`,
    from: "auditor",
    to: "verifier",
    content: `check ${repairs.length} verified repairs together`,
  });
  await deps.crew.claim(id, "verifier");
  const worktree = await ensureWorktree({
    repoRoot: deps.repoRoot,
    worktreesDir: deps.worktreesDir,
    ...(deps.runId === undefined ? {} : { runId: deps.runId }),
    investigationId: COMBINED,
    base: deps.targetRevision,
  });
  const combination = new Combination(deps, worktree);
  const combined = await combination.run(repairs);
  deps.store.update((state) => {
    state.combined = combined;
  });
  await deps.crew.acknowledge(id, "verifier", `combined repair ${combined.repair}`, combination.refs);
  return combined;
}

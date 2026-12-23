import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  AgentWorkflowRunner,
  FileTraceSink,
  OmegaRuntime,
  ToolRegistry,
  defineWorkflow,
  toolStep,
} from "@future-agi/omega-core";
import type { AgentWorkflowRunOutput, AgentWorkflowStreamEvent, ToolDefinition } from "@future-agi/omega-core";
import type { Finding, Invariant, RepoModel, SourceRef } from "../model/types.ts";
import { buildBrief, buildRetryBrief, testArguments } from "./brief.ts";
import { describeMeasures } from "./gate.ts";
import type { GateCondition, GateResult, QualityGate } from "./gate.ts";
import { reviewRepair } from "./critic.ts";
import { runLab } from "./lab.ts";
import { heldLesson, keepLesson, lessonsSection, recallLessons, sentBackLesson } from "./lessons.ts";
import type { LessonSource, NewLesson, Recalled } from "./lessons.ts";
import type { Ledger } from "./ledger.ts";
import type { Crew } from "./mailbox.ts";
import { safeIdentifier } from "./paths.ts";
import { addsRegressionTest, protectedChanges, repairStatus } from "./status.ts";
import { writeFileAtomic, writeJsonAtomic } from "./store.ts";
import type { RunStore } from "./store.ts";
import { childEnvironment } from "./tirion.ts";
import type { Repairer, RepairResult } from "./tirion.ts";
import { findingsIn, scanOfChange } from "./tirionTools.ts";
import type { TirionTools } from "./tirionTools.ts";
import { describeReceipt, fileReceipt } from "./receipt.ts";
import type { SecretsVerdict } from "./receipt.ts";
import { STAGES } from "./types.ts";
import type {
  AttemptRecord,
  AttemptStatus,
  Clock,
  Halt,
  InvestigationState,
  JsonValue,
  RecordKind,
  RepairStatus,
  Role,
  Stage,
  StageResult,
} from "./types.ts";
import { candidateKey, experimentKey, findingRef, replayHeldOut } from "./verify.ts";
import type { ReproduceResult } from "./lab.ts";
import {
  changedFiles,
  commit,
  diff,
  ensureWorktree,
  headRevision,
  resetWorktree,
  restoreFromBase,
  worktreePlace,
} from "./worktree.ts";
import type { Worktree } from "./worktree.ts";

/** The first attempt plus two further ones, each fed the evidence of the failure before it. */
export const MAX_ATTEMPTS = 3;
const TEST_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_EVIDENCE_CHARS = 6000;

type CheckedStage = "test" | "gate" | "replay" | "challenge";
const PIPELINE: readonly CheckedStage[] = ["test", "gate", "replay", "challenge"];
const HALT_FOR: Record<CheckedStage, Halt> = {
  test: "tests-failed",
  gate: "gate-failed",
  replay: "replay-failed",
  challenge: "objection-upheld",
};

/** Who hands the work to whom at each stage. The receiver does the stage. */
const ROUTES: Record<Stage, { readonly from: Role; readonly to: Role }> = {
  reproduce: { from: "experimenter", to: "investigator" },
  diagnose: { from: "investigator", to: "analyst" },
  delegate: { from: "analyst", to: "repairer" },
  test: { from: "repairer", to: "verifier" },
  gate: { from: "verifier", to: "auditor" },
  replay: { from: "auditor", to: "verifier" },
  challenge: { from: "verifier", to: "critic" },
  settle: { from: "critic", to: "auditor" },
};

export interface InvestigationDeps {
  readonly runDir: string;
  readonly store: RunStore;
  readonly ledger: Ledger;
  readonly crew: Crew;
  readonly repairer: Repairer;
  /** Tries to break each repair that passed the replay. Without one the record says that nobody did. */
  readonly critic?: Repairer;
  /** Applies a verified repair that git could not merge onto the combined branch. Without one it is left out. */
  readonly merger?: Repairer;
  readonly gate: QualityGate;
  readonly clock: Clock;
  readonly model: RepoModel;
  readonly repoRoot: string;
  /** The target's directory, repo-relative with forward slashes. */
  readonly targetDir: string;
  readonly worktreesDir: string;
  /** Scopes branches and worktrees to this run, so a later run never touches an earlier run's pull requests. */
  readonly runId?: string;
  /** The revision the findings were made at; new worktrees branch from it. */
  readonly targetRevision: string;
  /** Candidates per scenario in the held-out replay. */
  readonly replayBudget: number;
  readonly repairTimeoutSeconds: number;
  /** Tirion's secret scanner and session export. Without them neither runs, and the record says so. */
  readonly tools?: TirionTools;
  /** The book of lessons kept across nights in Omega memory. Without one nothing is recalled or kept. */
  readonly lessons?: string;
}

const RECALLED_LESSONS = 3;

export interface InvestigationResult {
  readonly id: string;
  readonly repair: RepairStatus;
  readonly deferred: boolean;
}

/** Repairs another finding may lean on: everything checked held, even if SonarQube could not answer. */
const COVERING: ReadonlySet<RepairStatus> = new Set(["verified", "replay-passed-gate-unavailable"]);

/** Whether a reproduction attempt still shows what the finding broke. */
export function stillBroken(result: ReproduceResult, invariantId: string | null): boolean {
  if (result.reproduced) return true;
  return invariantId === null ? result.diverged : result.violated.includes(invariantId);
}

type StepResult = { readonly stage: string; readonly note: string };

function initialState(finding: Finding, baseRevision: string): InvestigationState {
  return {
    id: finding.id,
    findingId: finding.id,
    baseRevision,
    stage: "reproduce",
    completedStages: [],
    repair: "none",
    attempts: [],
    results: {},
    candidate: null,
    head: null,
    halted: null,
    deferredUntil: null,
    failures: 0,
    finished: false,
    checkpoint: null,
  };
}

function tail(text: string): string {
  return text.length > MAX_EVIDENCE_CHARS ? `...${text.slice(-MAX_EVIDENCE_CHARS)}` : text;
}

/** The event type of the delivery at which the finding's first violation happened. */
export function responsibleEventType(finding: Finding): string {
  const seq = finding.minimal.violations[0]?.deliverySeq;
  const delivery = seq === undefined ? finding.history.deliveries.at(-1) : finding.history.deliveries[seq];
  return delivery?.event.type ?? "unknown";
}

/** The invariant's own evidence, then the handlers of the responsible event type, then the others in the history. */
export function sourceRefsFor(finding: Finding, model: RepoModel): SourceRef[] {
  const responsible = responsibleEventType(finding);
  const others = finding.history.deliveries.map((delivery) => delivery.event.type);
  const order = [responsible, ...others.filter((type) => type !== responsible)];
  const handlers = order.flatMap((type) => model.handlers.filter((handler) => handler.eventType === type));
  return [...finding.refs, ...handlers.map((handler) => handler.ref)];
}

interface TestRun {
  readonly code: number;
  readonly output: string;
}

/** Runs the target's whole test suite in a worktree. */
export function runNodeTests(worktree: Worktree, targetDir: string): Promise<TestRun> {
  const options = {
    cwd: worktree.path,
    env: childEnvironment(process.env),
    timeout: TEST_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  };
  return new Promise((resolve) => {
    execFile(process.execPath, testArguments(targetDir), options, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : 1;
      resolve({ code, output: `${stdout}${stderr}` });
    });
  });
}

/** Open issues the pull request introduced go back to the repairer even when the gate passed. */
export function gateStageStatus(result: GateResult): StageResult["status"] {
  return result.status === "passed" && result.issues.length > 0 ? "failed" : result.status;
}

/** What each failing quality gate condition asks of a repair, in words the repairer can act on. */
const GATE_ADVICE: Readonly<Record<string, string>> = {
  new_duplicated_lines_density:
    "too much of the new code repeats other new code. Usually a test was copied to make another one: keep one test file and put shared setup in one helper, or delete the extra test.",
  new_reliability_rating: "the change adds a bug Sonar can see. Fix the issues listed below.",
  new_security_rating: "the change adds a vulnerability. Fix the issues listed below.",
  new_maintainability_rating: "the change adds code smells. Fix the issues listed below.",
  new_security_hotspots_reviewed: "the change adds a security hotspot. Avoid the flagged construct; the hotspots are listed below.",
  new_coverage: "the new code is not covered by tests.",
};

function describeCondition(condition: GateCondition): string {
  const advice = GATE_ADVICE[condition.metric];
  const measured = `- ${condition.metric}: ${condition.actual ?? "?"} (threshold ${condition.threshold ?? "?"})`;
  return advice === undefined ? measured : `${measured}: ${advice}`;
}

export function describeGate(result: GateResult): string {
  if (result.status === "unavailable") return result.reason;
  const failing = result.conditions.filter((condition) => condition.status === "ERROR");
  const conditions = failing.map(describeCondition);
  const issues = result.issues.map((i) => `- ${i.severity} ${i.rule} ${i.component}:${i.line ?? "?"} ${i.message}`);
  const open = result.issues.length > 0 ? `, with ${result.issues.length} open issues to fix` : "";
  const measured = result.status === "passed" && result.measures !== undefined && result.measures.length > 0
    ? [`- new code as SonarQube measured it: ${describeMeasures(result.measures)}`]
    : [];
  return [`quality gate ${result.status}${open} (${result.evidence.pullRequestUrl})`, ...conditions, ...issues, ...measured].join("\n");
}

/** One investigation: the eight steps of the Omega workflow and the state each leaves behind. */
export class InvestigationRun {
  readonly #deps: InvestigationDeps;
  readonly #finding: Finding;
  readonly #worktree: Worktree;
  #stage: Stage = "reproduce";
  #refs: string[] = [];

  private constructor(deps: InvestigationDeps, finding: Finding, worktree: Worktree) {
    this.#deps = deps;
    this.#finding = finding;
    this.#worktree = worktree;
  }

  static async create(deps: InvestigationDeps, finding: Finding): Promise<InvestigationRun> {
    deps.store.update((state) => {
      state.findings[finding.id] = finding;
      state.investigations[finding.id] ??= initialState(finding, deps.targetRevision);
    });
    const inv = deps.store.state.investigations[finding.id];
    const worktree = await ensureWorktree({
      repoRoot: deps.repoRoot,
      worktreesDir: deps.worktreesDir,
      ...(deps.runId === undefined ? {} : { runId: deps.runId }),
      investigationId: finding.id,
      base: inv?.baseRevision ?? deps.targetRevision,
    });
    return new InvestigationRun(deps, finding, worktree);
  }

  get #inv(): InvestigationState {
    const inv = this.#deps.store.state.investigations[this.#finding.id];
    if (inv === undefined) throw new Error(`no state for investigation ${this.#finding.id}`);
    return inv;
  }

  get worktree(): Worktree {
    return this.#worktree;
  }

  #save(change: (inv: InvestigationState) => void): void {
    this.#deps.store.update(() => change(this.#inv));
  }

  #now(): string {
    return this.#deps.clock().toISOString();
  }

  #log(kind: RecordKind, message: string, data?: JsonValue): void {
    const record = this.#deps.ledger.append({
      kind,
      message,
      investigationId: this.#finding.id,
      stage: this.#stage,
      role: ROUTES[this.#stage].to,
      ...(data === undefined ? {} : { data }),
    });
    this.#refs.push(record.hash);
  }

  #evidenceDir(): string {
    const dir = path.join(this.#deps.runDir, "evidence", safeIdentifier(this.#finding.id));
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  #evidence(name: string): string {
    return path.join(this.#evidenceDir(), name);
  }

  #targetFile(root: string): string {
    return path.join(root, this.#deps.targetDir, "afterimage.target.ts");
  }

  #invariant(): Invariant | null {
    const id = this.#finding.invariantId;
    return this.#deps.store.state.invariants.find((invariant) => invariant.id === id) ?? null;
  }

  #brief(): string {
    const brief = buildBrief({
      finding: this.#finding,
      invariant: this.#invariant(),
      sourceRefs: sourceRefsFor(this.#finding, this.#deps.model),
      targetDir: this.#deps.targetDir,
    });
    const lessons = this.#evidence("lessons.md");
    return existsSync(lessons) ? `${brief}\n${readFileSync(lessons, "utf8")}` : brief;
  }

  #lessonSource(): LessonSource {
    return {
      target: this.#deps.targetDir,
      run: path.basename(this.#deps.runDir),
      finding: this.#finding.id,
      title: this.#finding.title,
      eventType: responsibleEventType(this.#finding),
      learnedAt: this.#now(),
    };
  }

  /** Recalls what earlier repairs of this target learned, once, and keeps it beside the brief. */
  async #recallLessons(): Promise<void> {
    const book = this.#deps.lessons;
    if (book === undefined || existsSync(this.#evidence("lessons.md"))) return;
    const query = [this.#finding.title, this.#invariant()?.statement ?? "", responsibleEventType(this.#finding)].join(" ");
    const recalled: Recalled[] = await recallLessons(book, this.#deps.targetDir, query, RECALLED_LESSONS);
    writeFileAtomic(this.#evidence("lessons.md"), lessonsSection(recalled));
    const ids = recalled.map(({ lesson }) => lesson.id);
    const scores = recalled.map(({ score }) => Number(score.toFixed(3)));
    this.#log("fact", `Omega memory recalled ${recalled.length} lesson(s) from earlier repairs of ${this.#deps.targetDir}`, { lessons: ids, scores });
  }

  #keepLesson(lesson: NewLesson): void {
    const book = this.#deps.lessons;
    if (book === undefined) return;
    const kept = keepLesson(book, lesson);
    if (kept.added) this.#log("fact", `Omega memory kept lesson ${kept.lesson.id}: ${kept.lesson.text}`, { lesson: kept.lesson.id, tags: [...kept.lesson.tags] });
  }

  #halt(reason: Halt): void {
    this.#save((inv) => {
      inv.halted = reason;
      inv.repair = repairStatus(inv);
    });
  }

  /** Runs the investigation to its end, or resumes it from the checkpoint a killed process left. */
  async execute(): Promise<InvestigationResult> {
    const inv = this.#inv;
    if (!inv.finished) {
      this.#prepareRun();
      const output = await this.#runWorkflow();
      if (output.status !== "succeeded") throw new Error(this.#failureOf(output));
    }
    return { id: inv.id, repair: inv.repair, deferred: inv.halted === "deferred" };
  }

  /** A deferred investigation starts its workflow afresh; every completed stage is skipped by its own record. */
  #prepareRun(): void {
    if (this.#inv.halted !== "deferred") return;
    this.#save((inv) => {
      inv.halted = null;
      inv.deferredUntil = null;
      inv.checkpoint = null;
      inv.completedStages = inv.completedStages.filter((stage) => stage !== "settle");
    });
  }

  #failureOf(output: AgentWorkflowRunOutput): string {
    const failed = output.steps.find((step) => step.status === "failed");
    return `investigation ${this.#finding.id} ended ${output.status}${failed?.error === undefined ? "" : `: ${failed.error}`}`;
  }

  async #runWorkflow(): Promise<AgentWorkflowRunOutput> {
    const registry = new ToolRegistry();
    const steps = STAGES.map((name) => {
      const tool = this.#tool(name);
      registry.register(tool);
      return toolStep(name, tool, { input: { investigationId: this.#finding.id } });
    });
    const { workflow } = defineWorkflow({ id: "afterimage-investigation", name: "afterimage investigation", steps });
    const runner = new AgentWorkflowRunner({
      runtime: new OmegaRuntime({ tools: registry, trace: new FileTraceSink(this.#tracePath()) }),
      journal: false,
      onEvent: (event) => this.#onEvent(event),
    });
    const input = { input: { investigationId: this.#finding.id } };
    const { checkpoint } = this.#inv;
    if (checkpoint !== null && checkpoint.phase !== "finished") {
      this.#deps.ledger.append({
        kind: "system",
        message: `resuming from checkpoint ${checkpoint.superstep} (${checkpoint.phase})`,
        investigationId: this.#finding.id,
      });
      return runner.resume(workflow, input, { checkpoint });
    }
    return runner.run(workflow, input);
  }

  /** Omega's own trace of every tool call in this investigation, kept beside the ledger. */
  #tracePath(): string {
    return path.join(this.#deps.runDir, "traces", `${safeIdentifier(this.#finding.id)}.json`);
  }

  /** Every checkpoint is saved before the next step starts: the runner awaits this handler. */
  #onEvent(event: AgentWorkflowStreamEvent): void {
    const { checkpoint } = event;
    if (event.kind !== "workflow.checkpointed" || checkpoint === undefined) return;
    this.#save((inv) => {
      inv.checkpoint = checkpoint;
    });
  }

  #tool(name: Stage): ToolDefinition {
    return {
      name,
      description: `AFTERIMAGE investigation step ${name}`,
      inputSchema: { type: "object", properties: {}, additionalProperties: true },
      execute: async (): Promise<StepResult> => this.#step(name),
    };
  }

  /** Wraps a stage in its mailbox handoff, ledger records and skip rules. */
  async #step(name: Stage): Promise<StepResult> {
    const inv = this.#inv;
    if (inv.completedStages.includes(name)) return { stage: name, note: "already complete" };
    if (inv.halted !== null && name !== "settle") return { stage: name, note: `skipped: ${inv.halted}` };
    const route = ROUTES[name];
    this.#stage = name;
    this.#refs = [];
    this.#save(() => {
      inv.stage = name;
    });
    const { id } = await this.#deps.crew.send({
      investigationId: inv.id,
      stage: name,
      from: route.from,
      to: route.to,
      content: `${name}: ${this.#finding.title}`,
    });
    await this.#deps.crew.claim(id, route.to);
    this.#log("system", "step started");
    const note = await this.#body(name);
    this.#log("system", `step finished: ${note}`);
    await this.#deps.crew.acknowledge(id, route.to, note, this.#refs);
    if (inv.halted !== "deferred") {
      this.#save(() => {
        inv.completedStages.push(name);
      });
    }
    return { stage: name, note };
  }

  #body(name: Stage): Promise<string> {
    switch (name) {
      case "reproduce":
        return this.#reproduce();
      case "diagnose":
        return this.#diagnose();
      case "delegate":
        return this.#delegate();
      case "test":
      case "gate":
      case "replay":
      case "challenge":
        return this.#verifyUpTo(name);
      case "settle":
        return this.#settle();
    }
  }

  async #reproduce(): Promise<string> {
    const { candidate } = this.#inv;
    if (candidate !== null) return "reproduction already recorded";
    const result = await runLab<"reproduce">({
      command: "reproduce",
      targetFile: this.#targetFile(this.#deps.repoRoot),
      invariants: this.#deps.store.state.invariants,
      finding: findingRef(this.#finding),
    });
    const counts = `${result.matched}/${result.attempted}`;
    this.#log("fact", `the minimal history reproduced ${counts} times`, { reproduced: result.reproduced, violated: [...result.violated] });
    if (!result.reproduced || result.candidate === null) {
      this.#halt("not-reproduced");
      return `not reproduced (${counts})`;
    }
    const found = result.candidate;
    const key = experimentKey(this.#deps.targetRevision, this.#finding.minimal.scenarioId, candidateKey(found));
    this.#deps.store.update((state) => {
      const inv = state.investigations[this.#finding.id];
      if (inv !== undefined) inv.candidate = found;
      if (!state.experiments.includes(key)) state.experiments.push(key);
    });
    const cover = await this.#coveringRepair();
    if (cover === null) return `reproduced ${counts}`;
    this.#save((inv) => {
      inv.coveredBy = cover;
    });
    this.#halt("covered");
    return `reproduced ${counts}, and already removed by the repair of ${cover}`;
  }

  /**
   * An earlier repair of this run whose branch no longer shows this finding: one cause, one repair.
   * The combined branch replays this finding as well, so the claim is checked again.
   */
  async #coveringRepair(): Promise<string | null> {
    const { store, repoRoot, worktreesDir, runId, targetRevision } = this.#deps;
    const judged = Object.values(store.state.investigations).filter(
      (inv) => inv.id !== this.#finding.id && inv.head !== null && inv.baseRevision === targetRevision && COVERING.has(inv.repair),
    );
    for (const other of judged) {
      const { dir } = worktreePlace({ repoRoot, worktreesDir, investigationId: other.id, base: targetRevision, ...(runId === undefined ? {} : { runId }) });
      if (!existsSync(dir) || (await headRevision(dir)) !== other.head) continue;
      const result = await runLab<"reproduce">({
        command: "reproduce",
        targetFile: this.#targetFile(dir),
        invariants: store.state.invariants,
        finding: findingRef(this.#finding),
      });
      if (stillBroken(result, this.#finding.invariantId)) continue;
      this.#log("fact", `the repair of ${other.id} (${other.head?.slice(0, 12)}) already removes this finding: its minimal history no longer breaks the rule there`, { coveredBy: other.id });
      return other.id;
    }
    return null;
  }

  async #diagnose(): Promise<string> {
    await this.#recallLessons();
    const brief = this.#brief();
    const type = responsibleEventType(this.#finding);
    writeJsonAtomic(this.#evidence("finding.json"), this.#finding);
    writeFileAtomic(this.#evidence("brief.md"), brief);
    const handlers = this.#deps.model.handlers.filter((handler) => handler.eventType === type);
    const where = handlers.map((handler) => `${handler.ref.file}:${handler.ref.line}`);
    this.#log("inference", `the violation happens while handling ${type}`, { handlers: where });
    this.#log("hypothesis", `the cause lies in the handler of ${type}; a repair must hold in other histories too`);
    return `responsible event type ${type}; brief of ${brief.length} characters`;
  }

  async #delegate(): Promise<string> {
    if (this.#inv.attempts.some((attempt) => attempt.status === "committed")) {
      return "a repair is already committed";
    }
    const outcome = await this.#attempt(this.#brief());
    return `attempt ${this.#inv.attempts.length}: ${outcome}`;
  }

  /** Starts an attempt, or restarts the one a killed process left running, in a reset worktree. */
  async #beginAttempt(): Promise<AttemptRecord> {
    const last = this.#inv.attempts.at(-1);
    if (last?.status === "running") {
      await resetWorktree(this.#worktree);
      this.#save(() => {
        last.startedAt = this.#now();
        last.note = "restarted after an interruption";
      });
      this.#log("system", `attempt ${last.n} restarted in a reset worktree`);
      return last;
    }
    const record: AttemptRecord = {
      n: this.#inv.attempts.length + 1,
      startedAt: this.#now(),
      status: "running",
      commit: null,
      sessionId: null,
      note: "",
    };
    this.#save((inv) => {
      inv.attempts.push(record);
    });
    return record;
  }

  #settleAttempt(record: AttemptRecord, status: AttemptStatus, note: string, commitId: string | null = null): AttemptStatus {
    this.#save((inv) => {
      record.status = status;
      record.note = note;
      record.commit = commitId;
      if (commitId !== null) inv.head = commitId;
    });
    return status;
  }

  async #attempt(task: string): Promise<AttemptStatus> {
    const record = await this.#beginAttempt();
    this.#log("system", `attempt ${record.n}: handing the task to the repairer`);
    const resumeSession = this.#earlierSession(record);
    if (resumeSession !== undefined) this.#log("system", `attempt ${record.n} continues Tirion session ${resumeSession}`);
    const result = await this.#deps.repairer.repair({
      task,
      worktree: this.#worktree.path,
      timeoutSeconds: this.#deps.repairTimeoutSeconds,
      ...(resumeSession === undefined ? {} : { resumeSession }),
    });
    await this.#recordRepairer(record, result);
    if (result.status === "deferred") {
      this.#halt("deferred");
      return this.#settleAttempt(record, "deferred", result.outcome);
    }
    if (result.status === "failed") return this.#afterStoppedRun(record, result);
    const status = await this.#commitAttempt(record);
    if (status === "no-change") this.#halt("no-change");
    return status;
  }

  /**
   * A run that ended early (a refused command, a timeout) may still have left a good change. If it
   * changed something, commit it and let the tests, gate and replay judge it. If not, try again.
   */
  async #afterStoppedRun(record: AttemptRecord, result: RepairResult): Promise<AttemptStatus> {
    const reason = result.exitClassification === "" ? result.outcome : `${result.exitClassification} (${result.outcome})`;
    const changes = await changedFiles(this.#worktree);
    if (changes.length > 0) {
      this.#log("fact", `the repairer stopped early (${reason}) but changed ${changes.length} file(s); the independent checks will judge the change`);
      return this.#commitAttempt(record);
    }
    this.#settleAttempt(record, "failed", result.outcome);
    if (!this.#canRetry()) {
      this.#halt("repairer-failed");
      return "failed";
    }
    this.#log("fact", `the repairer stopped early (${reason}) without changing anything; trying again`);
    return this.#attempt(buildRetryBrief(this.#brief(), "your previous session", `It ended early: ${reason}. ${result.finalText}`));
  }

  /** The latest session an earlier attempt left, so a retry keeps what the repairer already learned. */
  #earlierSession(record: AttemptRecord): string | undefined {
    const earlier = this.#inv.attempts.filter((attempt) => attempt.n < record.n && attempt.sessionId !== null);
    return earlier.at(-1)?.sessionId ?? undefined;
  }

  async #recordRepairer(record: AttemptRecord, result: RepairResult): Promise<void> {
    const file = this.#evidence("tirion.json");
    const previous: unknown = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
    const history = Array.isArray(previous) ? previous : [];
    writeJsonAtomic(file, [...history, { attempt: record.n, at: this.#now(), ...result }]);
    this.#save(() => {
      record.sessionId = result.sessionId;
    });
    this.#log("fact", `repairer ${result.status}: ${result.outcome}`, { sessionId: result.sessionId, exitCode: result.exitCode, usage: result.usage });
    if (result.finalText !== "") this.#log("hypothesis", `the repairer reports: ${result.finalText.slice(0, 500)}`);
    await this.#exportTranscript(`tirion-session-${record.n}.html`, result.sessionId);
  }

  /** Tirion's own record of the session, every tool call and reply, kept as evidence beside the diff. */
  async #exportTranscript(name: string, sessionId: string | null): Promise<void> {
    const { tools } = this.#deps;
    if (tools === undefined || sessionId === null) return;
    const saved = await tools.exportSession(this.#worktree.path, sessionId, this.#evidence(name));
    this.#log("fact", saved ? `Tirion's transcript of session ${sessionId} saved as ${name}` : `Tirion could not export session ${sessionId}`, { sessionId, file: saved ? name : null });
  }

  /** Reverts forbidden edits, then commits what is left. */
  async #commitAttempt(record: AttemptRecord): Promise<AttemptStatus> {
    const forbidden = protectedChanges(await changedFiles(this.#worktree));
    if (forbidden.length > 0) {
      await restoreFromBase(this.#worktree, forbidden.map((change) => change.file));
      this.#log("fact", `restored files the brief forbids touching: ${forbidden.map((change) => change.file).join(", ")}`);
    }
    this.#save((inv) => {
      inv.repair = "proposed";
    });
    const made = await commit(this.#worktree, `AFTERIMAGE repair for ${this.#finding.id}, attempt ${record.n}`);
    if (made === null) return this.#settleAttempt(record, "no-change", "the repairer changed nothing new");
    writeFileAtomic(this.#evidence("diff.patch"), await diff(this.#worktree));
    this.#settleAttempt(record, "committed", `committed ${made.slice(0, 12)}`, made);
    this.#save((inv) => {
      inv.repair = repairStatus(inv);
    });
    this.#log("fact", `committed ${made} on ${this.#worktree.branch}`);
    return "committed";
  }

  #canRetry(): boolean {
    return this.#inv.attempts.filter((attempt) => attempt.status !== "deferred").length < MAX_ATTEMPTS;
  }

  /**
   * Checks the repair through `upTo`, returning evidence to the repairer for each failure while
   * attempts remain. A new commit makes earlier results stale, so earlier stages run again.
   */
  async #verifyUpTo(upTo: CheckedStage): Promise<string> {
    for (;;) {
      const failure = await this.#firstFailure(upTo);
      if (failure === null) return this.#summaryOf(upTo);
      this.#keepLesson(sentBackLesson(this.#lessonSource(), failure.stage, this.#inv.attempts.length, failure.result.summary));
      if (!this.#canRetry()) {
        this.#halt(HALT_FOR[failure.stage]);
        return `${failure.stage} failed after ${this.#inv.attempts.length} attempts`;
      }
      const brief = buildRetryBrief(this.#brief(), failure.stage, failure.result.summary);
      if ((await this.#attempt(brief)) !== "committed") return `${failure.stage} failed and the retry produced no usable change`;
    }
  }

  #summaryOf(stage: CheckedStage): string {
    return this.#inv.results[stage]?.summary.split("\n")[0] ?? `${stage} done`;
  }

  async #firstFailure(upTo: CheckedStage): Promise<{ stage: CheckedStage; result: StageResult } | null> {
    for (const stage of PIPELINE.slice(0, PIPELINE.indexOf(upTo) + 1)) {
      const result = await this.#check(stage);
      if (result.status === "failed") return { stage, result };
    }
    return null;
  }

  /** Runs one check for the branch's current commit, or returns the result already saved for it. */
  async #check(stage: CheckedStage): Promise<StageResult> {
    const { head, results } = this.#inv;
    if (head === null) throw new Error("there is no committed repair to check");
    const saved = results[stage];
    if (saved?.commit === head) return saved;
    const result = await this.#runCheck(stage, head);
    this.#save((inv) => {
      inv.results[stage] = result;
      inv.repair = repairStatus(inv);
    });
    this.#log("fact", `${stage} ${result.status} for ${head.slice(0, 12)}`);
    return result;
  }

  #runCheck(stage: CheckedStage, head: string): Promise<StageResult> {
    switch (stage) {
      case "test":
        return this.#runTests(head);
      case "gate":
        return this.#runGate(head);
      case "replay":
        return this.#runReplay(head);
      case "challenge":
        return this.#runChallenge(head);
    }
  }

  async #runTests(head: string): Promise<StageResult> {
    if (!addsRegressionTest(await changedFiles(this.#worktree))) {
      return { commit: head, status: "failed", summary: "No regression test was added. Add a new *.test.ts file that fails without your change." };
    }
    const run = await runNodeTests(this.#worktree, this.#deps.targetDir);
    appendFileSync(this.#evidence("tests.txt"), `== commit ${head}, exit code ${run.code} ==\n${run.output}\n`);
    return run.code === 0
      ? { commit: head, status: "passed", summary: "all tests passed" }
      : { commit: head, status: "failed", summary: `tests failed with exit code ${run.code}\n${tail(run.output)}` };
  }

  async #runGate(head: string): Promise<StageResult> {
    const stopped = await this.#secretsIn(head);
    if (stopped !== null) return stopped;
    const result = await this.#deps.gate.check({
      worktree: this.#worktree,
      investigationId: this.#finding.id,
      title: `AFTERIMAGE: ${this.#finding.title}`,
    });
    writeJsonAtomic(this.#evidence("gate.json"), result);
    return { commit: head, status: gateStageStatus(result), summary: describeGate(result) };
  }

  /**
   * Tirion's scanner, built on SonarQube's secret rules, reads the worktree before anything is pushed.
   * A secret in a file the repair touched fails the gate without publishing the branch. Without a scan
   * the branch is not published either, and the gate counts as not run.
   */
  async #secretsIn(head: string): Promise<StageResult | null> {
    const { tools } = this.#deps;
    if (tools === undefined) return null;
    const files = (await changedFiles(this.#worktree)).map((change) => change.file);
    const scan = scanOfChange(await tools.scanSecrets(this.#worktree.path), files);
    const touched = findingsIn(scan, files);
    writeJsonAtomic(this.#evidence("secrets.json"), { commit: head, ...scan, blocking: touched });
    this.#log("fact", `secret scan ${scan.outcome} for ${head.slice(0, 12)}: ${scan.detail}`, { outcome: scan.outcome, blocking: touched.length });
    if (scan.outcome === "unavailable") return { commit: head, status: "unavailable", summary: `not published, because the secret scan did not run: ${scan.detail}` };
    if (touched.length === 0) return null;
    const where = touched.map((finding) => `- ${finding.name} (${finding.rspec}) at ${finding.path}:${finding.line ?? "?"}`);
    return { commit: head, status: "failed", summary: ["The change adds a secret, so it was not published. Remove it:", ...where].join("\n") };
  }

  /** Replays the neighbourhood of every scenario. The evidence returned to the repairer never lists those histories. */
  async #runReplay(head: string): Promise<StageResult> {
    const { candidate } = this.#inv;
    if (candidate === null) throw new Error("the finding was never reproduced");
    const report = await replayHeldOut({
      baselineFile: this.#targetFile(this.#deps.repoRoot),
      patchedFile: this.#targetFile(this.#worktree.path),
      invariants: this.#deps.store.state.invariants,
      scenarioId: this.#finding.minimal.scenarioId,
      candidate,
      invariantId: this.#finding.invariantId,
      budget: this.#deps.replayBudget,
    });
    writeJsonAtomic(this.#evidence("replay.json"), report);
    this.#log("fact", `held-out replay ran ${report.heldOut} histories and ${report.passed ? "found no problem" : `found ${report.failures.length} problems`}`);
    return report.passed
      ? { commit: head, status: "passed", summary: `${report.heldOut} held-out histories held` }
      : { commit: head, status: "failed", summary: `Other histories, which are not shown, still break the invariant or diverge (${report.failures.length} checks failed in ${report.heldOut} histories). Fix the cause, not this one history.` };
  }

  /** The critic proposes histories, the lab runs them. Its confirmed objections go back to the repairer in full. */
  async #runChallenge(head: string): Promise<StageResult> {
    const { critic, repoRoot, targetDir, repairTimeoutSeconds, store } = this.#deps;
    if (critic === undefined) return { commit: head, status: "unavailable", summary: "no critic was configured" };
    await resetWorktree(this.#worktree, head);
    const review = await reviewRepair({
      critic,
      finding: this.#finding,
      invariants: store.state.invariants,
      diff: await diff(this.#worktree),
      targetDir,
      worktree: this.#worktree.path,
      timeoutSeconds: repairTimeoutSeconds,
      baselineFile: this.#targetFile(repoRoot),
      patchedFile: this.#targetFile(this.#worktree.path),
      discardEdits: () => resetWorktree(this.#worktree, head),
    });
    const { status, summary, answer, outcomes, rejected } = review;
    const previous = this.#readEvidence("critic.json")?.["reviews"];
    writeJsonAtomic(this.#evidence("critic.json"), { reviews: [...(Array.isArray(previous) ? previous : []), { commit: head, at: this.#now(), ...review }] });
    const upheld = outcomes.filter((outcome) => outcome.problems.length > 0).length;
    this.#log("fact", `the critic proposed ${outcomes.length + rejected} histories; the lab ran ${outcomes.filter((outcome) => outcome.ran).length} and confirmed ${upheld} objections`, { sessionId: answer.sessionId, usage: answer.usage, unusable: rejected });
    await this.#exportTranscript(`critic-session-${head.slice(0, 12)}.html`, answer.sessionId);
    return { commit: head, status, summary };
  }

  #readEvidence(name: string): Record<string, unknown> | null {
    const file = this.#evidence(name);
    if (!existsSync(file)) return null;
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  }

  #secretsVerdict(): SecretsVerdict | null {
    const saved = this.#readEvidence("secrets.json");
    if (saved === null) return null;
    const blocking = Array.isArray(saved["blocking"]) ? saved["blocking"].length : 0;
    return { commit: String(saved["commit"]), outcome: String(saved["outcome"]), detail: String(saved["detail"]), blocking };
  }

  #pullRequestUrl(): string | null {
    const evidence = this.#readEvidence("gate.json")?.["evidence"];
    const url = typeof evidence === "object" && evidence !== null ? (evidence as Record<string, unknown>)["pullRequestUrl"] : null;
    return typeof url === "string" ? url : null;
  }

  /** Files an Omega evidence proof receipt for a repair that reached a verdict, so the claim can be checked later. */
  async #fileReceipt(status: RepairStatus): Promise<void> {
    const { head, attempts, results } = this.#inv;
    if (head === null || status === "deferred") return;
    const record = await fileReceipt(path.join(this.#deps.runDir, "proof-receipts.json"), {
      investigationId: this.#finding.id,
      title: this.#finding.title,
      head,
      branch: this.#worktree.branch,
      repair: status,
      attempts: attempts.length,
      results,
      secrets: this.#secretsVerdict(),
      generatedAt: this.#now(),
      evidenceFiles: readdirSync(this.#evidenceDir()).sort(),
      ledgerHashes: [...this.#refs],
      pullRequestUrl: this.#pullRequestUrl(),
    });
    this.#log("fact", `Omega proof receipt ${record.id} filed: ${describeReceipt(record)}`, { receipt: record.id, status: record.status, passed: record.passed });
  }

  async #settle(): Promise<string> {
    const status = repairStatus(this.#inv);
    if (this.#inv.head !== null) writeFileAtomic(this.#evidence("diff.patch"), await diff(this.#worktree));
    this.#log("verdict", `repair ${status}`, { status, attempts: this.#inv.attempts.length });
    await this.#fileReceipt(status);
    if (COVERING.has(status) && this.#inv.head !== null) {
      const files = (await changedFiles(this.#worktree)).map((change) => change.file);
      this.#keepLesson(heldLesson(this.#lessonSource(), status, this.#inv.attempts.length, files));
    }
    const deferred = status === "deferred";
    this.#save((inv) => {
      inv.repair = status;
      inv.finished = !deferred;
      inv.stage = deferred ? inv.stage : "done";
    });
    if (this.#inv.head !== null) this.#log("fact", `the branch ${this.#worktree.branch} stays for a person to review`, { head: await headRevision(this.#worktree.path) });
    return `repair ${status}`;
  }
}

export function runInvestigation(deps: InvestigationDeps, finding: Finding): Promise<InvestigationResult> {
  return InvestigationRun.create(deps, finding).then((run) => run.execute());
}

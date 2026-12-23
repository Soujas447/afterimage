import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import path from "node:path";
import { mapRepository } from "../cartographer/index.ts";
import type { Finding, RepoModel } from "../model/types.ts";
import { combineIsDue, combineRepairs } from "./combine.ts";
import type { BranchGate, QualityGate } from "./gate.ts";
import type { TirionTools } from "./tirionTools.ts";
import { runInvestigation } from "./investigation.ts";
import type { InvestigationDeps, InvestigationResult } from "./investigation.ts";
import { runLab } from "./lab.ts";
import type { ExploreResult } from "./lab.ts";
import { Ledger } from "./ledger.ts";
import { Crew } from "./mailbox.ts";
import { RunStore, newRunState } from "./store.ts";
import type { Repairer } from "./tirion.ts";
import type { Clock } from "./types.ts";
import { experimentKey } from "./verify.ts";
import { headRevision, repoRoot } from "./worktree.ts";

const MINUTE = 60 * 1000;
/** Exploration budgets, one per round: each round tries more histories than the last. */
export const DEFAULT_BUDGETS: readonly number[] = [100, 200, 400, 800];
/** An investigation that throws this many times is given up on. */
const MAX_FAILURES = 3;

export interface ExploreRequest {
  readonly targetFile: string;
  readonly inferred: RepoModel["invariants"];
  readonly budget: number;
}

export type ExploreFn = (request: ExploreRequest) => Promise<ExploreResult>;
export type InvestigateFn = (deps: InvestigationDeps, finding: Finding) => Promise<InvestigationResult>;

export interface NightOptions {
  /** The target's directory. */
  readonly target: string;
  /** Length of a new run. A resumed run keeps its deadline unless this is given. */
  readonly hours?: number;
  readonly runDir: string;
  readonly clock: Clock;
  readonly repairer: Repairer;
  /** Tries to break each repair. It proposes histories; the lab decides. */
  readonly critic?: Repairer;
  /** Applies a verified repair that git could not merge onto the combined branch. */
  readonly merger?: Repairer;
  /** The book of lessons Omega memory keeps across nights. Without one nothing is recalled or kept. */
  readonly lessons?: string;
  readonly gate: QualityGate;
  /** Tirion's secret scanner and session export, handed to every investigation. */
  readonly tools?: TirionTools;
  readonly sleep?: (ms: number) => Promise<void>;
  /** How often an idle run looks at the target's git revision. */
  readonly intervalMs?: number;
  readonly heartbeatMs?: number;
  /** How long deferred work waits before it is tried again. */
  readonly backoffMs?: number;
  readonly budgets?: readonly number[];
  /** One pass: a single round of exploration, every confirmed finding investigated, then exit. */
  readonly once?: boolean;
  readonly replayBudget?: number;
  readonly repairTimeoutSeconds?: number;
  readonly explore?: ExploreFn;
  readonly investigate?: InvestigateFn;
  readonly revisionOf?: (repoRoot: string) => Promise<string>;
  readonly pid?: number;
  readonly isAlive?: (pid: number) => boolean;
}

/** One ledger line for the base branch's gate. The report counts these by their status word. */
export function describeBase(main: BranchGate): string {
  if (main.status === "unavailable") return `SonarQube gate on ${main.branch}: unavailable (${main.reason})`;
  const failing = main.failing.length === 0 ? "" : `; failing ${main.failing.join(", ")}`;
  return `SonarQube gate on ${main.branch}: ${main.status} for ${main.revision.slice(0, 12)}, analysed ${main.analysisDate}${failing}`;
}

export interface NightSummary {
  readonly runId: string;
  readonly runDir: string;
  readonly rounds: number;
  readonly findings: number;
  readonly investigated: number;
  readonly verified: number;
  readonly review: number;
  readonly deferred: number;
  readonly closed: string;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function createLockFile(file: string, pid: number): boolean {
  try {
    const fd = openSync(file, "wx");
    writeSync(fd, String(pid));
    closeSync(fd);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** Takes the run directory's lock. A lock whose process is gone is taken over, and the takeover is recorded. */
export function acquireLock(
  runDir: string,
  pid: number,
  isAlive: (pid: number) => boolean,
  ledger: Ledger,
): () => void {
  const file = path.join(runDir, "night.lock");
  if (!createLockFile(file, pid)) {
    const other = Number.parseInt(readFileSync(file, "utf8"), 10);
    if (Number.isInteger(other) && other !== pid && isAlive(other)) {
      throw new Error(`the run directory ${runDir} is in use by process ${other}`);
    }
    ledger.append({ kind: "system", message: `took over a stale lock left by process ${Number.isNaN(other) ? "unknown" : other}` });
    rmSync(file, { force: true });
    if (!createLockFile(file, pid)) throw new Error(`could not take the lock in ${runDir}`);
  }
  return () => rmSync(file, { force: true });
}

function toPosix(file: string): string {
  return file.split(path.sep).join("/");
}

class Night {
  readonly #options: NightOptions;
  readonly #store: RunStore;
  readonly #ledger: Ledger;
  readonly #crew: Crew;
  readonly #root: string;
  readonly #targetAbs: string;
  readonly #model: RepoModel;
  readonly #deps: InvestigationDeps;
  readonly #investigate: InvestigateFn;
  readonly #explore: ExploreFn;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #budgets: readonly number[];
  #combineFailures = 0;

  constructor(parts: {
    options: NightOptions;
    store: RunStore;
    ledger: Ledger;
    crew: Crew;
    root: string;
    targetAbs: string;
    model: RepoModel;
  }) {
    const { options, store, ledger, crew, root, targetAbs, model } = parts;
    this.#options = options;
    this.#store = store;
    this.#ledger = ledger;
    this.#crew = crew;
    this.#root = root;
    this.#targetAbs = targetAbs;
    this.#model = model;
    this.#budgets = options.budgets ?? DEFAULT_BUDGETS;
    this.#investigate = options.investigate ?? runInvestigation;
    this.#explore = options.explore ?? ((request) => runLab<"explore">({ command: "explore", ...request }));
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#deps = {
      runDir: path.resolve(options.runDir),
      store,
      ledger,
      crew,
      repairer: options.repairer,
      gate: options.gate,
      clock: options.clock,
      model,
      repoRoot: root,
      targetDir: toPosix(path.relative(root, targetAbs)),
      worktreesDir: path.join(root, ".afterimage", "worktrees"),
      runId: store.state.runId,
      targetRevision: store.state.targetRevision,
      replayBudget: options.replayBudget ?? 120,
      repairTimeoutSeconds: options.repairTimeoutSeconds ?? 1800,
      ...(options.critic === undefined ? {} : { critic: options.critic }),
      ...(options.merger === undefined ? {} : { merger: options.merger }),
      ...(options.lessons === undefined ? {} : { lessons: options.lessons }),
      ...(options.tools === undefined ? {} : { tools: options.tools }),
    };
  }

  get #state(): RunStore["state"] {
    return this.#store.state;
  }

  #now(): number {
    return this.#options.clock().getTime();
  }

  #system(message: string, data?: Record<string, string | number>): void {
    this.#ledger.append({ kind: "system", message, ...(data === undefined ? {} : { data }) });
  }

  /** The cartographer hands its map to the analyst. A resumed run finds the same delivery. */
  async map(): Promise<void> {
    const { id } = await this.#crew.send({
      investigationId: "night",
      stage: "map",
      from: "cartographer",
      to: "analyst",
      content: `${this.#model.handlers.length} handlers, ${this.#model.invariants.length} candidate invariants`,
    });
    await this.#crew.claim(id, "analyst");
    const record = this.#ledger.append({
      kind: "fact",
      stage: "map",
      role: "cartographer",
      message: `mapped ${this.#model.filesScanned} files: ${this.#model.handlers.length} handlers, ${this.#model.invariants.length} candidate invariants`,
    });
    await this.#crew.acknowledge(id, "analyst", "repository mapped", [record.hash]);
  }

  async loop(): Promise<NightSummary> {
    const once = this.#options.once === true;
    while (this.#now() < Date.parse(this.#state.deadline)) {
      if (await this.#cycle()) continue;
      if (once) break;
      await this.#idle();
    }
    return this.#close(once ? "one pass finished" : "the deadline passed");
  }

  /** One unit of work: an investigation if one is due, else the next round of exploration, else the repairs together. */
  async #cycle(): Promise<boolean> {
    return (await this.#investigateNext()) || (await this.#exploreRound()) || (await this.#combine());
  }

  /** Tries the verified repairs together. A failure is recorded, and the same set waits before it is tried again. */
  async #combine(): Promise<boolean> {
    const deps = { ...this.#deps, targetRevision: this.#state.targetRevision };
    if (this.#combineFailures >= MAX_FAILURES || !combineIsDue(deps)) return false;
    try {
      await combineRepairs(deps);
      return true;
    } catch (error) {
      this.#combineFailures += 1;
      this.#system(`combining the repairs failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  #nextRunnable(): string | undefined {
    const now = this.#now();
    return this.#state.queue.find((id) => {
      const due = this.#state.investigations[id]?.deferredUntil ?? null;
      return due === null || Date.parse(due) <= now;
    });
  }

  async #investigateNext(): Promise<boolean> {
    const id = this.#nextRunnable();
    const finding = id === undefined ? undefined : this.#state.findings[id];
    if (id === undefined || finding === undefined) return false;
    try {
      this.#settleResult(id, await this.#investigate({ ...this.#deps, targetRevision: this.#state.targetRevision }, finding));
    } catch (error) {
      this.#recordFailure(id, error);
    }
    return true;
  }

  #backoffUntil(): string {
    return new Date(this.#now() + (this.#options.backoffMs ?? 30 * MINUTE)).toISOString();
  }

  #settleResult(id: string, result: InvestigationResult): void {
    if (result.deferred) {
      const until = this.#backoffUntil();
      this.#store.update((state) => {
        const inv = state.investigations[id];
        if (inv !== undefined) inv.deferredUntil = until;
      });
      this.#system(`investigation ${id} deferred until ${until}`, { until });
      return;
    }
    this.#store.update((state) => {
      state.queue = state.queue.filter((queued) => queued !== id);
    });
    this.#system(`investigation ${id} ended: ${result.repair}`);
  }

  #recordFailure(id: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const until = this.#backoffUntil();
    this.#store.update((state) => {
      const inv = state.investigations[id];
      if (inv === undefined) return;
      inv.failures += 1;
      inv.deferredUntil = until;
      if (inv.failures < MAX_FAILURES) return;
      inv.repair = "errored";
      inv.finished = true;
      state.queue = state.queue.filter((queued) => queued !== id);
    });
    this.#system(`investigation ${id} failed: ${message}`);
  }

  async #exploreRound(): Promise<boolean> {
    const round = this.#state.rounds;
    const maxRounds = this.#options.once === true ? 1 : this.#budgets.length;
    const budget = this.#budgets[round];
    if (round >= maxRounds || budget === undefined) return false;
    const revision = this.#state.targetRevision;
    const { id: delivery } = await this.#crew.send({
      investigationId: "night",
      stage: `explore-${revision.slice(0, 8)}-${round}`,
      from: "analyst",
      to: "experimenter",
      content: `explore with a budget of ${budget} histories per scenario`,
    });
    await this.#crew.claim(delivery, "experimenter");
    const result = await this.#explore({
      targetFile: path.join(this.#targetAbs, "afterimage.target.ts"),
      inferred: this.#model.invariants,
      budget,
    });
    const record = this.#absorb(result, round, budget);
    await this.#crew.acknowledge(delivery, "experimenter", `round ${round + 1} finished`, [record]);
    await this.#checkBase();
    return true;
  }

  /** The auditor reads SonarQube's verdict on the base branch itself, so the night knows main is still green. */
  async #checkBase(): Promise<void> {
    const read = this.#options.gate.baseStatus;
    if (read === undefined) return;
    const main = await read.call(this.#options.gate);
    this.#ledger.append({ kind: "fact", stage: "sonar", role: "auditor", message: describeBase(main) });
  }

  /** Records a round: new experiments by key, new findings by id. Returns the ledger hash of the round's fact. */
  #absorb(result: ExploreResult, round: number, budget: number): string {
    const revision = this.#state.targetRevision;
    const fresh = result.experiments
      .map((experiment) => experimentKey(revision, experiment.scenarioId, experiment.key))
      .filter((key) => !this.#state.experiments.includes(key));
    const record = this.#ledger.append({
      kind: "fact",
      stage: "explore",
      role: "experimenter",
      message: `round ${round + 1} at budget ${budget}: ${result.historiesRun} histories run, ${result.skippedImpossible} impossible and ${result.skippedUnsupported} unsupported ones skipped, ${new Set(fresh).size} new experiments, ${result.findings.length} findings`,
    });
    this.#store.update((state) => {
      state.invariants = [...result.invariants];
      state.experiments.push(...new Set(fresh));
      state.rounds = round + 1;
    });
    if (result.unexercised.length > 0) {
      this.#system(`invariants never exercised, so their silence proves nothing: ${result.unexercised.join(", ")}`);
    }
    for (const finding of result.findings) this.#triage(finding);
    return record.hash;
  }

  /** Confirmed findings are queued. Suspicious and needs-review ones wait for a person. */
  #triage(finding: Finding): void {
    if (this.#state.findings[finding.id] !== undefined) return;
    const confirmed = finding.verdict === "confirmed";
    this.#store.update((state) => {
      state.findings[finding.id] = finding;
      if (confirmed) state.queue.push(finding.id);
      else state.review.push({ findingId: finding.id, verdict: finding.verdict, title: finding.title });
    });
    this.#ledger.append({
      kind: "verdict",
      role: "analyst",
      investigationId: finding.id,
      message: confirmed ? `confirmed: ${finding.title}` : `${finding.verdict}, left for a person: ${finding.title}`,
    });
  }

  /** Nothing to do: wait, say so now and then, and watch the target's revision. */
  async #idle(): Promise<void> {
    if (this.#heartbeat()) await this.#checkBase();
    const deadline = Date.parse(this.#state.deadline);
    const wait = Math.min(this.#options.intervalMs ?? 5 * MINUTE, Math.max(deadline - this.#now(), 0), this.#untilDeferred());
    await this.#sleep(wait);
    await this.#watchRevision();
  }

  #untilDeferred(): number {
    const due = this.#state.queue
      .map((id) => this.#state.investigations[id]?.deferredUntil)
      .filter((until): until is string => until !== null && until !== undefined)
      .map((until) => Date.parse(until) - this.#now());
    return due.length === 0 ? Number.POSITIVE_INFINITY : Math.max(Math.min(...due), 0);
  }

  /** Says the run is alive now and then. True when it did. */
  #heartbeat(): boolean {
    const last = this.#state.lastHeartbeat;
    const now = this.#now();
    if (last !== null && now - Date.parse(last) < (this.#options.heartbeatMs ?? 15 * MINUTE)) return false;
    this.#system(`heartbeat: waiting for a change at revision ${this.#state.targetRevision.slice(0, 12)}, ${this.#state.queue.length} queued`);
    this.#store.update((state) => {
      state.lastHeartbeat = new Date(now).toISOString();
    });
    return true;
  }

  async #watchRevision(): Promise<void> {
    const read = this.#options.revisionOf ?? headRevision;
    const revision = await read(this.#root);
    const before = this.#state.targetRevision;
    if (revision === before) return;
    this.#store.update((state) => {
      state.targetRevision = revision;
      state.rounds = 0;
    });
    this.#system(`the target moved from ${before.slice(0, 12)} to ${revision.slice(0, 12)}; exploring again`);
  }

  #close(reason: string): NightSummary {
    const closed = new Date(this.#now()).toISOString();
    this.#store.update((state) => {
      state.closed = closed;
    });
    this.#system(`closing: ${reason}`);
    const investigations = Object.values(this.#state.investigations);
    return {
      runId: this.#state.runId,
      runDir: path.resolve(this.#options.runDir),
      rounds: this.#state.rounds,
      findings: Object.keys(this.#state.findings).length,
      investigated: investigations.filter((inv) => inv.finished).length,
      verified: investigations.filter((inv) => inv.repair === "verified").length,
      review: this.#state.review.length,
      deferred: investigations.filter((inv) => inv.halted === "deferred").length,
      closed,
    };
  }
}

function openState(options: NightOptions, runId: string, revision: string, statePath: string): { store: RunStore; reason: string } {
  if (existsSync(statePath)) {
    const store = RunStore.load(statePath);
    const { hours } = options;
    if (hours !== undefined) {
      store.update((state) => {
        state.deadline = new Date(options.clock().getTime() + hours * 60 * MINUTE).toISOString();
      });
    }
    return { store, reason: "resume" };
  }
  if (options.hours === undefined) throw new Error("a new run needs a length in hours");
  const started = options.clock();
  const state = newRunState({
    runId,
    target: toPosix(options.target),
    targetRevision: revision,
    started: started.toISOString(),
    deadline: new Date(started.getTime() + options.hours * 60 * MINUTE).toISOString(),
  });
  return { store: RunStore.create(statePath, state), reason: "start" };
}

/**
 * Runs the night: map, then explore in growing rounds, investigate confirmed findings one at a
 * time, set the rest aside for a person, and wait for a changed revision when nothing is left.
 * Starting on an existing run directory resumes it.
 */
export async function runNight(options: NightOptions): Promise<NightSummary> {
  const runDir = path.resolve(options.runDir);
  mkdirSync(runDir, { recursive: true });
  const runId = path.basename(runDir);
  const ledger = Ledger.open(path.join(runDir, "ledger.jsonl"), {
    runId,
    clock: options.clock,
    logPath: path.join(runDir, "night.log"),
  });
  const release = acquireLock(runDir, options.pid ?? process.pid, options.isAlive ?? processAlive, ledger);
  try {
    const targetAbs = path.resolve(options.target);
    const root = await repoRoot(targetAbs);
    const revision = await (options.revisionOf ?? headRevision)(root);
    const { store, reason } = openState(options, runId, revision, path.join(runDir, "state.json"));
    store.update((state) => {
      state.boots.push({ at: options.clock().toISOString(), reason });
    });
    ledger.append({ kind: "system", message: `boot (${reason}) at revision ${store.state.targetRevision.slice(0, 12)}` });
    const crew = new Crew(path.join(runDir, "mailbox.json"), runId, options.clock);
    await crew.open(`AFTERIMAGE night run on ${store.state.target}`);
    const model = await mapRepository(targetAbs);
    const night = new Night({ options, store, ledger, crew, root, targetAbs, model });
    await night.map();
    return await night.loop();
  } finally {
    release();
  }
}

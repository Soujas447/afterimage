import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import path from "node:path";
import type { Finding, Invariant } from "../model/types.ts";
import type { InvestigationState, RepairStatus } from "./types.ts";

const RETRYABLE = new Set(["EPERM", "EBUSY", "EACCES"]);
const RENAME_ATTEMPTS = 8;

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function renameWithRetry(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (!RETRYABLE.has(code) || attempt >= RENAME_ATTEMPTS) throw error;
      pause(15 * attempt);
    }
  }
}

/** Writes a file so a reader sees the old content or the new, never half of it. */
export function writeFileAtomic(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  const fd = openSync(temp, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameWithRetry(temp, file);
}

export function writeJsonAtomic(file: string, value: unknown): void {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export interface Boot {
  readonly at: string;
  readonly reason: string;
}

/** A finding set aside for a person: suspicious or needing review, never sent to the repairer. */
export interface ReviewItem {
  readonly findingId: string;
  readonly verdict: string;
  readonly title: string;
}

/** A verified repair that could not be merged with the others, and the files it conflicts in. */
export interface LeftOut {
  readonly id: string;
  readonly conflicts: readonly string[];
}

/** The verified repairs of a run on one branch, judged as one change. */
export interface CombinedRepair {
  /** The revision and the repairs' commits: the same set is not combined twice. */
  readonly signature: string;
  readonly head: string;
  readonly branch: string;
  readonly included: readonly string[];
  readonly leftOut: readonly LeftOut[];
  /** Repairs git could not merge that the merger, a Tirion session, applied on top. Absent in older runs. */
  readonly reapplied?: readonly string[];
  readonly results: InvestigationState["results"];
  readonly repair: RepairStatus;
  /** Confirmed findings that showed only once the other faults were repaired. */
  readonly surfaced: readonly string[];
  readonly pullRequestUrl: string | null;
}

/** Everything a restarted run needs. Saved atomically after every change. */
export interface RunState {
  readonly runId: string;
  readonly target: string;
  targetRevision: string;
  readonly started: string;
  deadline: string;
  boots: Boot[];
  /** Investigation ids waiting to run, oldest first. */
  queue: string[];
  findings: Record<string, Finding>;
  /** The stated and inferred invariants every investigation is judged against. */
  invariants: Invariant[];
  investigations: Record<string, InvestigationState>;
  review: ReviewItem[];
  /** Absent until at least two repairs are verified. */
  combined?: CombinedRepair;
  /** Keys of the experiments already run: revision, scenario and perturbations. */
  experiments: string[];
  /** Rounds of exploration finished at `targetRevision`. */
  rounds: number;
  lastHeartbeat: string | null;
  closed: string | null;
}

export function newRunState(init: Pick<RunState, "runId" | "target" | "targetRevision" | "started" | "deadline">): RunState {
  return {
    ...init,
    boots: [],
    queue: [],
    findings: {},
    invariants: [],
    investigations: {},
    review: [],
    experiments: [],
    rounds: 0,
    lastHeartbeat: null,
    closed: null,
  };
}

/** The run's `state.json`. Every `update` is saved before it returns. */
export class RunStore {
  readonly #file: string;
  readonly state: RunState;

  constructor(file: string, state: RunState) {
    this.#file = file;
    this.state = state;
  }

  static create(file: string, state: RunState): RunStore {
    const store = new RunStore(file, state);
    store.save();
    return store;
  }

  static load(file: string): RunStore {
    return new RunStore(file, JSON.parse(readFileSync(file, "utf8")) as RunState);
  }

  save(): void {
    writeJsonAtomic(this.#file, this.state);
  }

  update(change: (state: RunState) => void): void {
    change(this.state);
    this.save();
  }
}

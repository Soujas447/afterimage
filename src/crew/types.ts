import type { AgentWorkflowCheckpoint } from "@future-agi/omega-core";
import type { Candidate } from "../lab/index.ts";

/** The only way crew code learns the time. The CLI injects the real clock; tests inject a fixed one. */
export type Clock = () => Date;

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type RecordKind = "fact" | "inference" | "hypothesis" | "verdict" | "system";

export const ROLES = [
  "cartographer",
  "analyst",
  "experimenter",
  "investigator",
  "repairer",
  "verifier",
  "critic",
  "auditor",
] as const;
export type Role = (typeof ROLES)[number];

/** The workflow steps of one investigation, in order. */
export const STAGES = ["reproduce", "diagnose", "delegate", "test", "gate", "replay", "challenge", "settle"] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Where a repair stands. The happy path is proposed, applied, tests-passed, gate-passed, verified.
 * `replay-passed-gate-unavailable` is the most an unavailable gate can reach: never `verified`.
 */
export type RepairStatus =
  | "none"
  | "proposed"
  | "applied"
  | "tests-passed"
  | "gate-passed"
  | "verified"
  | "replay-passed-gate-unavailable"
  | "not-reproduced"
  | "covered"
  | "no-change"
  | "tests-failed"
  | "gate-failed"
  | "replay-failed"
  | "objection-upheld"
  | "deferred"
  | "errored";

/** Why an investigation stopped before `settle`. */
export type Halt =
  | "not-reproduced"
  /** An earlier repair of the same run already removes it. */
  | "covered"
  | "deferred"
  | "no-change"
  | "repairer-failed"
  | "tests-failed"
  | "gate-failed"
  | "replay-failed"
  | "objection-upheld";

export type AttemptStatus = "running" | "committed" | "no-change" | "deferred" | "failed";

export interface AttemptRecord {
  readonly n: number;
  startedAt: string;
  status: AttemptStatus;
  commit: string | null;
  sessionId: string | null;
  note: string;
}

/** What one verification stage concluded about one commit. */
export interface StageResult {
  /** Head commit the result was computed for; a new commit makes it stale. */
  readonly commit: string;
  readonly status: "passed" | "failed" | "unavailable";
  readonly summary: string;
}

export interface InvestigationState {
  readonly id: string;
  readonly findingId: string;
  readonly baseRevision: string;
  stage: Stage | "done";
  completedStages: Stage[];
  repair: RepairStatus;
  attempts: AttemptRecord[];
  /** `challenge` is the critic's review. It can fail a repair, never verify one. */
  results: { test?: StageResult; gate?: StageResult; replay?: StageResult; challenge?: StageResult };
  /** The candidate that reproduces the finding, once `reproduce` found it. */
  candidate: Candidate | null;
  /** The branch's latest commit made by a repair attempt. */
  head: string | null;
  /** Why later stages are skipped: set by a stage that ended the investigation or deferred it. */
  halted: Halt | null;
  /** The investigation whose repair already removes this finding. */
  coveredBy?: string;
  deferredUntil: string | null;
  failures: number;
  finished: boolean;
  checkpoint: AgentWorkflowCheckpoint | null;
}

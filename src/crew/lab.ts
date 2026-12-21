import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Candidate } from "../lab/index.ts";
import type { Finding, Invariant } from "../model/types.ts";
import { asRecord } from "./json.ts";

/** Everything that loads a target runs in a child process, so a changed revision is always read afresh. */
const CHILD = fileURLToPath(new URL("./labChild.ts", import.meta.url));

/** What the lab says about one experiment, without the full histories. */
export interface ExperimentSummary {
  readonly id: string;
  readonly scenarioId: string;
  readonly key: string;
  readonly invariantIds: readonly string[];
  readonly diverged: boolean;
}

export interface ExploreResult {
  readonly findings: readonly Finding[];
  readonly invariants: readonly Invariant[];
  readonly experiments: readonly ExperimentSummary[];
  readonly historiesRun: number;
  readonly skippedImpossible: number;
  readonly skippedUnsupported: number;
  readonly unexercised: readonly string[];
}

export interface ReproduceResult {
  readonly reproduced: boolean;
  readonly candidate: Candidate | null;
  readonly matched: number;
  readonly attempted: number;
  readonly violated: readonly string[];
  readonly diverged: boolean;
}

/** The outcome of one history: which invariants broke, whether it diverged, and a hash of its end state. */
export interface HistoryResult {
  readonly key: string;
  readonly violated: readonly string[];
  readonly diverged: boolean;
  readonly outcome: string;
}

export interface ScenarioRun {
  readonly scenarioId: string;
  /** Hash of the nominal outcome. */
  readonly nominal: string;
  readonly results: readonly HistoryResult[];
}

export interface NeighbourhoodResult {
  readonly scenarios: readonly ScenarioRun[];
}

export interface FindingRef {
  readonly scenarioId: string;
  readonly invariantId: string | null;
  readonly perturbations: Finding["minimal"]["perturbations"];
  readonly outcomeHash: string;
  /** Event ids in the order the minimal history first delivered them, when no perturbation explains it. */
  readonly deliveryOrder: readonly string[];
}

export interface ExtraHistory {
  readonly scenarioId: string;
  readonly candidate: Candidate;
}

export interface ScenarioOutline {
  readonly id: string;
  /** The scenario's events in their normal order, with the outside effects each one's handler performs. */
  readonly events: readonly { readonly id: string; readonly type: string; readonly effects: number }[];
}

export interface OutlineResult {
  readonly scenarios: readonly ScenarioOutline[];
}

export type LabRequest =
  | { readonly command: "outline"; readonly targetFile: string }
  | {
      readonly command: "explore";
      readonly targetFile: string;
      readonly inferred: readonly Invariant[];
      readonly budget: number;
    }
  | {
      readonly command: "reproduce";
      readonly targetFile: string;
      readonly invariants: readonly Invariant[];
      readonly finding: FindingRef;
    }
  | {
      readonly command: "neighbourhood";
      readonly targetFile: string;
      readonly invariants: readonly Invariant[];
      readonly budget: number;
      /** Histories to run in a scenario even when its neighbourhood does not include them. */
      readonly extra: readonly ExtraHistory[];
    };

export interface LabResults {
  readonly outline: OutlineResult;
  readonly explore: ExploreResult;
  readonly reproduce: ReproduceResult;
  readonly neighbourhood: NeighbourhoodResult;
}

export interface LabRunOptions {
  readonly timeoutMs?: number;
}

function lastJsonLine(stdout: string): unknown {
  const line = stdout
    .split("\n")
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith("{"))
    .at(-1);
  if (line === undefined) throw new Error("the lab child printed no result");
  return JSON.parse(line);
}

/** Sends one request to a fresh lab child and returns its answer. A crash or a bad answer rejects. */
export function runLab<C extends LabRequest["command"]>(
  request: Extract<LabRequest, { command: C }>,
  options: LabRunOptions = {},
): Promise<LabResults[C]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CHILD], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 10 * 60 * 1000);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`lab child exited with ${code}: ${stderr.trim().slice(-2000)}`));
      try {
        const answer = asRecord(lastJsonLine(stdout));
        resolve(answer["result"] as LabResults[C]);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

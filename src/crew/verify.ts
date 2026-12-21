import { createHash } from "node:crypto";
import type { Candidate } from "../lab/index.ts";
import type { Finding, Invariant } from "../model/types.ts";
import { runLab } from "./lab.ts";
import type { FindingRef, HistoryResult, NeighbourhoodResult, ScenarioRun } from "./lab.ts";

const MAX_LISTED_FAILURES = 20;

/** Identifies a history within its scenario: the perturbations and the order. */
export function candidateKey(candidate: Candidate): string {
  return JSON.stringify([candidate.perturbations, candidate.order ?? null]);
}

/** The key an experiment is stored under: revision, scenario and the history's own key. */
export function experimentKey(revision: string, scenarioId: string, history: string): string {
  return createHash("sha256")
    .update(JSON.stringify([revision, scenarioId, history]))
    .digest("hex")
    .slice(0, 16);
}

export function findingRef(finding: Finding): FindingRef {
  const order = finding.history.deliveries
    .filter((delivery) => delivery.attempt === 1 && delivery.cause === "nominal")
    .map((delivery) => delivery.event.id);
  return {
    scenarioId: finding.minimal.scenarioId,
    invariantId: finding.invariantId,
    perturbations: finding.minimal.perturbations,
    outcomeHash: finding.minimal.outcomeHash,
    deliveryOrder: [...new Set(order)],
  };
}

export interface ReplayReport {
  readonly passed: boolean;
  /** Histories run in the patched target other than the original one. */
  readonly heldOut: number;
  readonly failures: readonly string[];
}

export interface OriginalHistory {
  readonly scenarioId: string;
  readonly key: string;
}

interface Indexed {
  readonly nominal: string;
  readonly byKey: ReadonlyMap<string, HistoryResult>;
}

function indexScenario(run: ScenarioRun): Indexed {
  return { nominal: run.nominal, byKey: new Map(run.results.map((result) => [result.key, result])) };
}

function judgeResult(
  result: HistoryResult,
  before: HistoryResult | undefined,
  label: string,
  isOriginal: boolean,
  invariantId: string | null,
): string[] {
  const found: string[] = [];
  if (invariantId !== null && result.violated.includes(invariantId)) {
    found.push(`${label} still breaks ${invariantId}`);
  }
  if (invariantId === null && isOriginal && result.diverged) found.push(`${label} still diverges`);
  for (const id of result.violated) {
    if (id !== invariantId && before?.violated.includes(id) !== true) found.push(`${label} newly breaks ${id}`);
  }
  const untouched = !isOriginal && result.outcome === before?.outcome;
  if (result.diverged && before?.diverged !== true && !untouched) {
    found.push(`${label} newly diverges from every valid ordering`);
  }
  return found;
}

/**
 * Judges a repair by the whole neighbourhood of every scenario: the finding's invariant must never
 * break, no other invariant may break that held before, no divergence may appear that was absent
 * before, and every nominal outcome must be unchanged. A replay that ran no held-out history fails.
 *
 * A held-out history that ends exactly as it did before the repair is not a new divergence: the fault can add
 * wrong outcomes to the valid ones, and removing it then exposes histories the repair never touched.
 */
export function compareRuns(
  baseline: NeighbourhoodResult,
  patched: NeighbourhoodResult,
  original: OriginalHistory,
  invariantId: string | null,
): ReplayReport {
  const before = new Map(baseline.scenarios.map((run) => [run.scenarioId, indexScenario(run)]));
  const failures: string[] = [];
  let heldOut = 0;
  let sawOriginal = false;
  for (const run of patched.scenarios) {
    const prior = before.get(run.scenarioId);
    if (prior !== undefined && prior.nominal !== run.nominal) {
      failures.push(`the nominal outcome of ${run.scenarioId} changed`);
    }
    for (const result of run.results) {
      const isOriginal = run.scenarioId === original.scenarioId && result.key === original.key;
      sawOriginal ||= isOriginal;
      if (!isOriginal) heldOut += 1;
      const label = isOriginal ? "the original history" : `held-out history ${run.scenarioId} ${result.key}`;
      failures.push(...judgeResult(result, prior?.byKey.get(result.key), label, isOriginal, invariantId));
    }
  }
  if (!sawOriginal) failures.push("the original history was not replayed");
  if (heldOut === 0) failures.push("no held-out history ran");
  const listed = failures.slice(0, MAX_LISTED_FAILURES);
  if (failures.length > listed.length) listed.push(`... and ${failures.length - listed.length} more`);
  return { passed: failures.length === 0, heldOut, failures: listed };
}

/** A history someone proposes against a repair, and why it should break. */
export interface Challenge {
  readonly scenarioId: string;
  readonly reason: string;
  readonly candidate: Candidate;
}

export interface ChallengeOutcome {
  readonly scenarioId: string;
  readonly reason: string;
  readonly perturbations: Candidate["perturbations"];
  /** False when the history is impossible, or could not be run both before and after the repair. */
  readonly ran: boolean;
  /** What the repair gets wrong in it. Empty when the repair held. */
  readonly problems: readonly string[];
}

/** Judges each proposed history by the rules of the held-out replay. */
export function judgeChallenges(
  baseline: NeighbourhoodResult,
  patched: NeighbourhoodResult,
  challenges: readonly Challenge[],
  invariantId: string | null,
): ChallengeOutcome[] {
  const resultIn = (run: NeighbourhoodResult, challenge: Challenge): HistoryResult | undefined =>
    run.scenarios
      .find((scenario) => scenario.scenarioId === challenge.scenarioId)
      ?.results.find((result) => result.key === candidateKey(challenge.candidate));
  return challenges.map((challenge) => {
    const { scenarioId, reason, candidate } = challenge;
    const before = resultIn(baseline, challenge);
    const after = resultIn(patched, challenge);
    const ran = before !== undefined && after !== undefined;
    const problems = ran ? judgeResult(after, before, "this history", false, invariantId) : [];
    return { scenarioId, reason, perturbations: candidate.perturbations, ran, problems };
  });
}

export interface ReplayRequest {
  /** `afterimage.target.ts` of the pristine checkout, the baseline. */
  readonly baselineFile: string;
  /** `afterimage.target.ts` inside the repair's worktree. */
  readonly patchedFile: string;
  readonly invariants: readonly Invariant[];
  readonly scenarioId: string;
  readonly candidate: Candidate;
  readonly invariantId: string | null;
  readonly budget: number;
}

/** Runs the neighbourhood of every scenario before and after the repair and compares them. */
export async function replayHeldOut(request: ReplayRequest): Promise<ReplayReport> {
  const shared = {
    invariants: request.invariants,
    budget: request.budget,
    extra: [{ scenarioId: request.scenarioId, candidate: request.candidate }],
  };
  const baseline = await runLab<"neighbourhood">({ command: "neighbourhood", targetFile: request.baselineFile, ...shared });
  const patched = await runLab<"neighbourhood">({ command: "neighbourhood", targetFile: request.patchedFile, ...shared });
  const original = { scenarioId: request.scenarioId, key: candidateKey(request.candidate) };
  return compareRuns(baseline, patched, original, request.invariantId);
}

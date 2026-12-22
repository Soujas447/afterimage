import type { InvestigationState, StageResult } from "../crew/types.ts";

export type CheckName = keyof InvestigationState["results"];

const REPAIR_WORDS: Readonly<Record<string, string>> = {
  none: "no repair attempted",
  proposed: "proposed",
  applied: "applied",
  "tests-passed": "tests passed",
  "gate-passed": "gate passed",
  verified: "verified",
  "replay-passed-gate-unavailable": "replay passed, but SonarQube did not run, so it is not verified",
  "not-reproduced": "not reproduced, so no repair was attempted",
  covered: "already removed by another repair, so not repaired again",
  "no-change": "the repairer changed nothing",
  "tests-failed": "tests failed",
  "gate-failed": "SonarQube gate failed",
  "replay-failed": "held-out replay failed",
  "objection-upheld": "the lab confirmed an objection of the critic",
  deferred: "deferred until the repairer is available",
  errored: "errored",
};

/** A repair status as words. An unknown status reads "not recorded". */
export function repairWords(status: string | undefined): string {
  return (status === undefined ? undefined : REPAIR_WORDS[status]) ?? "not recorded";
}

export interface RepairStep {
  readonly name: string;
  /** One of: reached, not reached, not run, failed, SonarQube did not run. */
  readonly state: string;
}

/** The result of a check, only when it was computed for the branch's current commit. */
export function currentResult(inv: InvestigationState, stage: CheckName): StageResult | undefined {
  const result = inv.results[stage];
  return result !== undefined && result.commit === inv.head ? result : undefined;
}

function stepState(result: StageResult | undefined, unavailable: string): string {
  if (result === undefined) return "not run";
  if (result.status === "passed") return "reached";
  return result.status === "failed" ? "failed" : unavailable;
}

/** The critic's step. A run made before there was a critic has none. */
function criticStep(inv: InvestigationState): RepairStep[] {
  const result = currentResult(inv, "challenge");
  return result === undefined ? [] : [{ name: "critic answered", state: stepState(result, "not run") }];
}

/** Proposed, applied, tests passed, gate passed, replay passed, critic answered, verified, each said in words. */
export function repairSteps(inv: InvestigationState): RepairStep[] {
  const made = inv.head !== null;
  return [
    { name: "proposed", state: made || inv.attempts.length > 0 ? "reached" : "not reached" },
    { name: "applied", state: made ? "reached" : "not reached" },
    { name: "tests passed", state: made ? stepState(currentResult(inv, "test"), "not run") : "not reached" },
    { name: "gate passed", state: made ? stepState(currentResult(inv, "gate"), "SonarQube did not run") : "not reached" },
    { name: "replay passed", state: made ? stepState(currentResult(inv, "replay"), "not run") : "not reached" },
    ...criticStep(inv),
    { name: "verified", state: inv.repair === "verified" ? "reached" : "not reached" },
  ];
}

/** Ends `text` with exactly one full stop, so a title that already has one does not get two. */
export function asSentence(text: string): string {
  const trimmed = text.trimEnd();
  return trimmed.endsWith(".") || trimmed.endsWith("?") || trimmed.endsWith("!") ? trimmed : `${trimmed}.`;
}

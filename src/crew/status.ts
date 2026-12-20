import path from "node:path";
import type { ChangedFile } from "./worktree.ts";
import type { InvestigationState, RepairStatus, StageResult } from "./types.ts";

/**
 * Where a repair stands, derived only from what has been checked for the branch's current commit.
 * `verified` needs a passed gate and a passed replay: an unavailable gate tops out at
 * `replay-passed-gate-unavailable`.
 */
export function repairStatus(inv: Pick<InvestigationState, "halted" | "head" | "results">): RepairStatus {
  const { halted, head, results } = inv;
  if (halted === "deferred" || halted === "not-reproduced") return halted;
  if (head === null) return halted === "repairer-failed" ? "errored" : halted === "no-change" ? "no-change" : "none";
  const current = (result: StageResult | undefined): StageResult | undefined =>
    result?.commit === head ? result : undefined;
  const test = current(results.test);
  const gate = current(results.gate);
  const replay = current(results.replay);
  if (test === undefined) return "applied";
  if (test.status !== "passed") return "tests-failed";
  if (gate === undefined) return "tests-passed";
  if (gate.status === "failed") return "gate-failed";
  if (replay === undefined) return gate.status === "passed" ? "gate-passed" : "tests-passed";
  if (replay.status !== "passed") return "replay-failed";
  return gate.status === "passed" ? "verified" : "replay-passed-gate-unavailable";
}

const TEST_FILE = /\.test\.ts$/;
const TARGET_FILE = "afterimage.target.ts";

/** Changes the brief forbids: the target adapter, and any edit or deletion of an existing test. */
export function protectedChanges(files: readonly ChangedFile[]): ChangedFile[] {
  return files.filter(
    (change) => path.posix.basename(change.file) === TARGET_FILE || (TEST_FILE.test(change.file) && change.status !== "A"),
  );
}

/** The brief asks for a regression test: a new `*.test.ts` file. */
export function addsRegressionTest(files: readonly ChangedFile[]): boolean {
  return files.some((change) => change.status === "A" && TEST_FILE.test(change.file));
}

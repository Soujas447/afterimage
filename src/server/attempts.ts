import type { LedgerRecord } from "../crew/ledger.ts";

export type CheckState = "passed" | "failed" | "not run";

/** One commit the repairer made, and what each check said about exactly that commit. */
export interface AttemptView {
  readonly n: number;
  readonly commit: string;
  readonly at: string;
  readonly tests: CheckState;
  readonly gate: CheckState;
  readonly replay: CheckState;
  /** Whether the repair held in the histories the critic proposed. */
  readonly critic: CheckState;
  /** The held-out replay's own words, such as "ran 425 histories and found 7 problems". */
  readonly replayDetail: string | null;
  /** The ledger records the row is built from. */
  readonly refs: readonly string[];
}

const COMMITTED = /^committed ([0-9a-f]{7,40}) on /;
const CHECKED = /^(test|gate|replay|challenge) (passed|failed) for ([0-9a-f]{7,40})$/;
const REPLAY_RAN = /^held-out replay (ran .+)$/;
const CHECK_NAMES = { test: "tests", gate: "gate", replay: "replay", challenge: "critic" } as const;

type Mutable = { -readonly [K in keyof AttemptView]: AttemptView[K] } & { refs: string[] };

function sameCommit(full: string, short: string): boolean {
  return full.startsWith(short) || short.startsWith(full);
}

function applyCheck(attempt: Mutable, match: RegExpExecArray, record: LedgerRecord): void {
  const check = CHECK_NAMES[match[1] as keyof typeof CHECK_NAMES];
  attempt[check] = match[2] === "passed" ? "passed" : "failed";
  attempt.refs.push(record.hash);
}

/**
 * The attempts of one investigation, rebuilt from its ledger records. A check counts for an attempt
 * only when the record names that attempt's commit, so a result is never moved onto another commit.
 */
export function attemptsOf(records: readonly LedgerRecord[], investigationId: string): AttemptView[] {
  const attempts: Mutable[] = [];
  for (const record of records) {
    if (record.investigationId !== investigationId) continue;
    const committed = COMMITTED.exec(record.message);
    if (committed !== null) {
      const commit = committed[1] ?? "";
      attempts.push({ n: attempts.length + 1, commit, at: record.at, tests: "not run", gate: "not run", replay: "not run", critic: "not run", replayDetail: null, refs: [record.hash] });
      continue;
    }
    const last = attempts.at(-1);
    if (last === undefined) continue;
    const checked = CHECKED.exec(record.message);
    if (checked !== null && sameCommit(last.commit, checked[3] ?? "")) applyCheck(last, checked, record);
    const ran = REPLAY_RAN.exec(record.message);
    if (ran !== null) last.replayDetail = ran[1] ?? null;
  }
  return attempts;
}

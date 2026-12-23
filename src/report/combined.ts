import type { LedgerRecord } from "../crew/ledger.ts";
import type { RunState } from "../crew/store.ts";
import type { RepairStatus, StageResult } from "../crew/types.ts";
import type { Claim } from "./report.ts";
import { repairWords } from "./words.ts";

/** The verified repairs on one branch, for the interface. */
export interface CombinedView {
  readonly repair: RepairStatus;
  readonly repairWords: string;
  readonly included: number;
  readonly leftOut: readonly { readonly title: string; readonly conflicts: readonly string[] }[];
  /** Repairs git could not merge that Tirion applied on top. */
  readonly reapplied: readonly string[];
  readonly surfaced: readonly string[];
  readonly checks: Readonly<Record<"test" | "gate" | "replay", StageResult["status"] | "not run">>;
  readonly replay: string | null;
  readonly branch: string;
  readonly pullRequestUrl: string | null;
}

function titleIn(state: RunState, id: string): string {
  return state.findings[id]?.title ?? id;
}

/** Only pull requests on GitHub are linked. */
function safeUrl(url: string | null): string | null {
  return url?.startsWith("https://github.com/") === true ? url : null;
}

export function combinedView(state: RunState): CombinedView | null {
  const { combined } = state;
  if (combined === undefined) return null;
  const { results } = combined;
  return {
    repair: combined.repair,
    repairWords: repairWords(combined.repair),
    included: combined.included.length,
    leftOut: combined.leftOut.map((item) => ({ title: titleIn(state, item.id), conflicts: item.conflicts })),
    reapplied: (combined.reapplied ?? []).map((id) => titleIn(state, id)),
    surfaced: combined.surfaced.map((id) => titleIn(state, id)),
    checks: { test: results.test?.status ?? "not run", gate: results.gate?.status ?? "not run", replay: results.replay?.status ?? "not run" },
    replay: results.replay?.summary ?? null,
    branch: combined.branch,
    pullRequestUrl: safeUrl(combined.pullRequestUrl),
  };
}

/** What the report says about the repairs together, each line backed by the ledger. */
export function combinedClaims(state: RunState, records: readonly LedgerRecord[]): Claim[] {
  const view = combinedView(state);
  if (view === null) return [];
  const own = records.filter((record) => record.stage === "combine");
  const claim = (text: string, start: string): Claim => ({
    text,
    refs: own.filter((record) => record.message.startsWith(start)).slice(-1).map((record) => record.hash),
    subject: null,
  });
  const { test, gate, replay } = view.checks;
  const where = view.pullRequestUrl ?? view.branch;
  return [
    claim(`${view.included} verified repairs on one branch: ${view.repairWords} (tests ${test}, SonarQube ${gate}, held-out replay ${replay}). A person reviews and merges it: ${where}`, "combined repair "),
    claim(`After the repairs: ${view.surfaced.length} new confirmed fault(s) surfaced.`, "explored the repaired service"),
    ...state.combined?.leftOut.map((item) => claim(`Left out because it conflicts in ${item.conflicts.join(", ")}: ${titleIn(state, item.id)}`, `left out ${item.id}`)) ?? [],
    ...(state.combined?.reapplied ?? []).map((id) => claim(`Merged by Tirion because git could not: ${titleIn(state, id)}`, `the merger reapplied ${id}`)),
  ];
}

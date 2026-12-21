import type { LedgerRecord } from "../crew/ledger.ts";
import { readReceipts, tirionUsage, transcriptsOf } from "./run.ts";
import type { ReceiptSummary, RunSnapshot, TirionUsage } from "./run.ts";

/** How often each outcome of one kind of check was written to the ledger. */
export type Tally = Readonly<Record<string, number>>;

/** What Tirion, SonarQube and Omega did in a run, counted from its files and ledger and nothing else. */
export interface ToolUse {
  readonly tirion: TirionUsage & { readonly transcripts: number; readonly resumed: number };
  readonly secretScans: Tally;
  readonly gateChecks: Tally;
  /** SonarQube's gate on the base branch itself, read each round. */
  readonly baseGate: Tally;
  readonly omega: { readonly receipts: readonly ReceiptSummary[]; readonly checkpointsResumed: number };
}

const SECRET_SCAN = /^secret scan (clean|findings|unavailable) for /;
const GATE_CHECK = /^gate (passed|failed|unavailable) for /;
const BASE_GATE = /^SonarQube gate on [^:]+: (OK|ERROR|unavailable)/;

function tally(records: readonly LedgerRecord[], pattern: RegExp): Tally {
  const counts: Record<string, number> = {};
  for (const record of records) {
    const outcome = pattern.exec(record.message)?.[1];
    if (outcome !== undefined) counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

function countWhere(records: readonly LedgerRecord[], test: (message: string) => boolean): number {
  return records.filter((record) => test(record.message)).length;
}

export function toolUse(run: RunSnapshot): ToolUse {
  const ids = run.state === null ? [] : Object.keys(run.state.investigations);
  const transcripts = ids.reduce((sum, id) => sum + transcriptsOf(run.dir, id).length, 0);
  return {
    tirion: {
      ...tirionUsage(run.dir, ids),
      transcripts,
      resumed: countWhere(run.records, (message) => /^attempt \d+ continues Tirion session /.test(message)),
    },
    secretScans: tally(run.records, SECRET_SCAN),
    gateChecks: tally(run.records, GATE_CHECK),
    baseGate: tally(run.records, BASE_GATE),
    omega: {
      receipts: readReceipts(run.dir),
      checkpointsResumed: countWhere(run.records, (message) => message.startsWith("resuming from checkpoint ")),
    },
  };
}

function describeTally(counts: Tally, none: string): string {
  const parts = Object.entries(counts).map(([outcome, count]) => `${count} ${outcome}`);
  return parts.length === 0 ? none : parts.join(", ");
}

function dollars(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(2)}`;
}

function receiptLine(receipt: ReceiptSummary): string {
  const checks = receipt.checks.map((check) => `${check.id} ${check.status}`).join(", ");
  const plain = (text: string): string => text.replaceAll(/[^\w .:-]/g, "");
  return `  - ${plain(receipt.id)}: ${plain(receipt.status)}, integrity ${plain(receipt.integrity) || "unknown"}; ${plain(checks)}`;
}

/** The report section. Every number in it is counted from the run's files. */
export function renderToolUse(use: ToolUse): string[] {
  const { tirion, omega } = use;
  const tokens = `${tirion.inputTokens} input and ${tirion.outputTokens} output tokens`;
  const cost = `estimated ${dollars(tirion.estimatedUsdMicros)}, of which the subscription covered ${dollars(tirion.subscriptionCoveredUsdMicros)}`;
  return [
    "## How Tirion, SonarQube and Omega were used",
    "",
    `- Tirion repaired in ${tirion.sessions} session(s), ${tirion.resumed} of them continuing an earlier session: ${tokens}, ${cost}. ${tirion.transcripts} transcript(s) exported as evidence.`,
    `- Tirion's secret scan, on SonarQube's secret rules, before any push: ${describeTally(use.secretScans, "not recorded in this run")}.`,
    `- SonarQube quality gate on the repair pull requests: ${describeTally(use.gateChecks, "not recorded in this run")}.`,
    `- SonarQube quality gate on main, read by the auditor during the night: ${describeTally(use.baseGate, "not recorded in this run")}.`,
    `- Omega ran every investigation as a checkpointed workflow (${omega.checkpointsResumed} resumed from a checkpoint) and filed ${omega.receipts.length} evidence proof receipt(s):`,
    ...omega.receipts.map(receiptLine),
    "",
  ];
}

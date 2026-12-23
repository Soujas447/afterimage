import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Finding, Invariant } from "../model/types.ts";
import { asList, asRecord, asText } from "../crew/json.ts";
import { verifyLedger } from "../crew/ledger.ts";
import type { LedgerRecord, LedgerVerification } from "../crew/ledger.ts";
import type { Boot, ReviewItem, RunState } from "../crew/store.ts";
import type { InvestigationState, JsonValue, RecordKind } from "../crew/types.ts";

/** Everything the interface and the report know about a run: what is on disk, nothing else. */
export interface RunSnapshot {
  readonly dir: string;
  readonly exists: boolean;
  /** Null when `state.json` is missing or unreadable. */
  readonly state: RunState | null;
  readonly stateProblem: string | null;
  readonly records: readonly LedgerRecord[];
  /** Null when there is no ledger. */
  readonly verification: LedgerVerification | null;
}

export const EVIDENCE_FILES = [
  "finding.json",
  "brief.md",
  "diff.patch",
  "tests.txt",
  "gate.json",
  "replay.json",
  "critic.json",
  "tirion.json",
  "secrets.json",
  "lessons.md",
] as const;
/** Tirion's own HTML export of one repair session, one per attempt. */
export type TranscriptName = `tirion-session-${number}.html`;
export type EvidenceName = (typeof EVIDENCE_FILES)[number] | TranscriptName;
const REPAIR_TRANSCRIPT = /^tirion-session-[1-9]\d{0,2}\.html$/;
const CRITIC_TRANSCRIPT = /^critic-session-[0-9a-f]{12}\.html$/;

const KINDS: readonly string[] = ["fact", "inference", "hypothesis", "verdict", "system"];
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isEvidenceName(name: string): name is EvidenceName {
  return (EVIDENCE_FILES as readonly string[]).includes(name) || isTranscriptName(name);
}

export function isTranscriptName(name: string): name is TranscriptName {
  return REPAIR_TRANSCRIPT.test(name) || CRITIC_TRANSCRIPT.test(name);
}

/** A single path segment that cannot climb out of its directory. */
export function isSafeSegment(name: string): boolean {
  return SAFE_SEGMENT.test(name);
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseRecord(line: string): LedgerRecord | null {
  try {
    const r = asRecord(JSON.parse(line));
    const { seq, hash, message, at } = r;
    if (typeof seq !== "number" || typeof hash !== "string" || typeof message !== "string" || typeof at !== "string") {
      return null;
    }
    const kind = typeof r["kind"] === "string" && KINDS.includes(r["kind"]) ? (r["kind"] as RecordKind) : "system";
    return {
      seq,
      at,
      runId: asText(r["runId"]),
      investigationId: nullableText(r["investigationId"]),
      stage: nullableText(r["stage"]),
      role: nullableText(r["role"]),
      kind,
      message,
      data: (r["data"] ?? null) as JsonValue,
      prev: asText(r["prev"]),
      hash,
    };
  } catch {
    return null;
  }
}

function readRecords(file: string): LedgerRecord[] {
  const found: LedgerRecord[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const record = line.trim() === "" ? null : parseRecord(line);
    if (record !== null) found.push(record);
  }
  return found;
}

/** Fills in what an older or half-written `state.json` lacks, so no screen has to check for it. */
function normaliseState(value: unknown): RunState | null {
  const r = asRecord(value);
  if (typeof r["runId"] !== "string") return null;
  return {
    ...(r as unknown as RunState),
    target: asText(r["target"]),
    targetRevision: asText(r["targetRevision"]),
    started: asText(r["started"]),
    deadline: asText(r["deadline"]),
    boots: asList(r["boots"]) as Boot[],
    queue: asList(r["queue"]) as string[],
    findings: asRecord(r["findings"]) as Record<string, Finding>,
    invariants: asList(r["invariants"]) as Invariant[],
    investigations: asRecord(r["investigations"]) as Record<string, InvestigationState>,
    review: asList(r["review"]) as ReviewItem[],
    experiments: asList(r["experiments"]) as string[],
    rounds: typeof r["rounds"] === "number" ? r["rounds"] : 0,
    lastHeartbeat: nullableText(r["lastHeartbeat"]),
    closed: nullableText(r["closed"]),
  };
}

function readState(file: string): { state: RunState | null; problem: string | null } {
  if (!existsSync(file)) return { state: null, problem: null };
  try {
    const state = normaliseState(JSON.parse(readFileSync(file, "utf8")));
    return { state, problem: state === null ? "state.json is not a run state" : null };
  } catch (error) {
    return { state: null, problem: `state.json could not be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Reads a run directory. Missing files give empty parts, never an error. */
export function readRun(dir: string): RunSnapshot {
  const root = path.resolve(dir);
  const ledgerFile = path.join(root, "ledger.jsonl");
  const hasLedger = existsSync(ledgerFile);
  const { state, problem } = readState(path.join(root, "state.json"));
  return {
    dir: root,
    exists: existsSync(root),
    state,
    stateProblem: problem,
    records: hasLedger ? readRecords(ledgerFile) : [],
    verification: hasLedger ? verifyLedger(ledgerFile) : null,
  };
}

/** The text of one evidence file of an investigation, or null when it does not exist. */
export function readEvidence(dir: string, investigationId: string, name: EvidenceName): string | null {
  if (!isSafeSegment(investigationId)) return null;
  const file = path.join(dir, "evidence", investigationId, name);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** The Tirion session transcripts kept for an investigation, in attempt order. */
export function transcriptsOf(dir: string, investigationId: string): TranscriptName[] {
  const folder = path.join(dir, "evidence", investigationId);
  if (!isSafeSegment(investigationId) || !existsSync(folder)) return [];
  const names = readdirSync(folder).filter((name): name is TranscriptName => REPAIR_TRANSCRIPT.test(name));
  const attempt = (name: string): number => Number(name.replace(/\D/g, ""));
  return names.sort((a, b) => attempt(a) - attempt(b));
}

/** One Omega evidence proof receipt as filed in `proof-receipts.json`. */
export interface ReceiptSummary {
  readonly id: string;
  readonly investigationId: string;
  readonly commit: string;
  readonly status: string;
  readonly passed: boolean;
  readonly integrity: string;
  readonly fingerprint: string;
  readonly generatedAt: string;
  readonly checks: readonly { readonly id: string; readonly status: string; readonly summary: string }[];
}

function toCheck(value: unknown): ReceiptSummary["checks"][number] {
  const check = asRecord(value);
  return { id: asText(check["id"]), status: asText(check["status"]), summary: asText(check["summary"]) };
}

function toReceipt(value: unknown): ReceiptSummary {
  const record = asRecord(value);
  const receipt = asRecord(record["receipt"]);
  const subject = asRecord(receipt["subject"]);
  return {
    id: asText(record["id"]),
    investigationId: asText(subject["id"]),
    commit: asText(subject["ref"]),
    status: asText(record["status"]),
    passed: record["passed"] === true,
    integrity: asText(asRecord(record["summary"])["integrity"]),
    fingerprint: asText(record["fingerprint"]),
    generatedAt: asText(record["generatedAt"]),
    checks: asList(receipt["checks"]).map(toCheck),
  };
}

/** The proof receipts a run filed, oldest first. A missing or unreadable file gives none. */
export function readReceipts(dir: string): ReceiptSummary[] {
  const file = path.join(dir, "proof-receipts.json");
  if (!existsSync(file)) return [];
  try {
    return asList(asRecord(JSON.parse(readFileSync(file, "utf8")))["records"]).map(toReceipt);
  } catch {
    return [];
  }
}

/** Tokens and estimated cost of every Tirion session, from each investigation's `tirion.json`. */
export interface TirionUsage {
  readonly sessions: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly estimatedUsdMicros: number;
  readonly subscriptionCoveredUsdMicros: number;
}

function addUsage(total: TirionUsage, entry: unknown): TirionUsage {
  const usage = asRecord(asRecord(entry)["usage"]);
  const count = (name: string): number => (typeof usage[name] === "number" ? usage[name] : 0);
  return {
    sessions: total.sessions + 1,
    inputTokens: total.inputTokens + count("inputTokens"),
    outputTokens: total.outputTokens + count("outputTokens"),
    estimatedUsdMicros: total.estimatedUsdMicros + count("estimatedUsdMicros"),
    subscriptionCoveredUsdMicros: total.subscriptionCoveredUsdMicros + count("subscriptionCoveredUsdMicros"),
  };
}

export function tirionUsage(dir: string, investigationIds: readonly string[]): TirionUsage {
  let total: TirionUsage = { sessions: 0, inputTokens: 0, outputTokens: 0, estimatedUsdMicros: 0, subscriptionCoveredUsdMicros: 0 };
  for (const id of investigationIds) {
    const text = readEvidence(dir, id, "tirion.json");
    if (text === null) continue;
    try {
      total = asList(JSON.parse(text)).reduce<TirionUsage>((sum, entry) => addUsage(sum, entry), total);
    } catch {
      continue;
    }
  }
  return total;
}

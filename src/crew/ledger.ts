import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Clock, JsonValue, RecordKind } from "./types.ts";

const GENESIS = "0".repeat(64);

export interface LedgerRecord {
  readonly seq: number;
  readonly at: string;
  readonly runId: string;
  readonly investigationId: string | null;
  readonly stage: string | null;
  readonly role: string | null;
  readonly kind: RecordKind;
  readonly message: string;
  readonly data: JsonValue;
  readonly prev: string;
  readonly hash: string;
}

/** What a caller supplies; the ledger adds seq, time, chain and hash. */
export interface LedgerEntry {
  readonly kind: RecordKind;
  readonly message: string;
  readonly investigationId?: string;
  readonly stage?: string;
  readonly role?: string;
  readonly data?: JsonValue;
}

export interface LedgerOptions {
  readonly runId: string;
  readonly clock: Clock;
  /** Where readable lines mirroring the records are appended (`night.log`). */
  readonly logPath?: string;
}

const KINDS: readonly string[] = ["fact", "inference", "hypothesis", "verdict", "system"];

/** The hashed form: fixed key order, so the hash never depends on how a line was parsed. */
function digest(record: Omit<LedgerRecord, "hash">): string {
  const { seq, at, runId, investigationId, stage, role, kind, message, data, prev } = record;
  const body = { seq, at, runId, investigationId, stage, role, kind, message, data, prev };
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

function isOptionalString(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function parseLine(line: string): LedgerRecord | null {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== "object" || value === null) return null;
    const r = value as Record<string, unknown>;
    const ok =
      typeof r["seq"] === "number" &&
      typeof r["at"] === "string" &&
      typeof r["runId"] === "string" &&
      isOptionalString(r["investigationId"]) &&
      isOptionalString(r["stage"]) &&
      isOptionalString(r["role"]) &&
      typeof r["kind"] === "string" &&
      KINDS.includes(r["kind"]) &&
      typeof r["message"] === "string" &&
      "data" in r &&
      typeof r["prev"] === "string" &&
      typeof r["hash"] === "string";
    return ok ? (r as unknown as LedgerRecord) : null;
  } catch {
    return null;
  }
}

export function formatLogLine(record: LedgerRecord): string {
  const where = [record.investigationId, record.stage].filter((part) => part !== null).join("/");
  const who = record.role === null ? "" : ` ${record.role}`;
  return `${record.at} [${record.kind}]${who}${where === "" ? "" : ` ${where}`} ${record.message}`;
}

/** Lines of a ledger file and whether its final line is incomplete or unreadable. */
function splitLedger(text: string): { lines: string[]; torn: boolean } {
  if (text === "") return { lines: [], torn: false };
  const lines = text.split("\n");
  const unterminated = lines.at(-1) !== "";
  if (!unterminated) lines.pop();
  const last = lines.at(-1);
  return { lines, torn: unterminated || (last !== undefined && parseLine(last) === null) };
}

/** Append-only, hash-chained JSONL. Reopening continues the chain. */
export class Ledger {
  readonly #file: string;
  readonly #options: LedgerOptions;
  #seq: number;
  #prev: string;

  private constructor(file: string, options: LedgerOptions, seq: number, prev: string) {
    this.#file = file;
    this.#options = options;
    this.#seq = seq;
    this.#prev = prev;
  }

  /** Opens or creates a ledger. A torn final line is removed and the removal is recorded. */
  static open(file: string, options: LedgerOptions): Ledger {
    mkdirSync(path.dirname(file), { recursive: true });
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const { lines, torn } = splitLedger(text);
    const droppedLine = torn ? lines.pop() : undefined;
    if (torn) writeFileSync(file, lines.map((line) => `${line}\n`).join(""));
    const last = lines.length === 0 ? null : parseLine(lines[lines.length - 1] ?? "");
    const ledger = new Ledger(file, options, last === null ? 0 : last.seq + 1, last?.hash ?? GENESIS);
    if (torn) {
      const bytes = Buffer.byteLength(droppedLine ?? "");
      ledger.append({ kind: "system", message: `dropped a torn final line of ${bytes} bytes`, data: { bytes } });
    }
    return ledger;
  }

  append(entry: LedgerEntry): LedgerRecord {
    const body: Omit<LedgerRecord, "hash"> = {
      seq: this.#seq,
      at: this.#options.clock().toISOString(),
      runId: this.#options.runId,
      investigationId: entry.investigationId ?? null,
      stage: entry.stage ?? null,
      role: entry.role ?? null,
      kind: entry.kind,
      message: entry.message,
      data: entry.data ?? null,
      prev: this.#prev,
    };
    const record: LedgerRecord = { ...body, hash: digest(body) };
    appendFileSync(this.#file, `${JSON.stringify(record)}\n`);
    if (this.#options.logPath !== undefined) {
      appendFileSync(this.#options.logPath, `${formatLogLine(record)}\n`);
    }
    this.#seq += 1;
    this.#prev = record.hash;
    return record;
  }
}

export interface LedgerVerification {
  readonly ok: boolean;
  readonly records: number;
  readonly problems: readonly string[];
}

function problemsOf(record: LedgerRecord | null, index: number, prev: string): string[] {
  if (record === null) return [`line ${index + 1}: not a ledger record`];
  const found: string[] = [];
  if (record.seq !== index) found.push(`line ${index + 1}: seq ${record.seq}, expected ${index}`);
  if (record.prev !== prev) found.push(`line ${index + 1}: prev does not match the previous record`);
  if (record.hash !== digest(record)) found.push(`line ${index + 1}: hash does not match the record`);
  return found;
}

/** Re-reads a ledger and checks every sequence number, link and hash. */
export function verifyLedger(file: string): LedgerVerification {
  const text = readFileSync(file, "utf8");
  const { lines } = splitLedger(text);
  const problems: string[] = [];
  let prev = GENESIS;
  lines.forEach((line, index) => {
    const record = parseLine(line);
    problems.push(...problemsOf(record, index, prev));
    prev = record?.hash ?? prev;
  });
  if (text !== "" && !text.endsWith("\n")) problems.push("torn final line: no line terminator");
  return { ok: problems.length === 0, records: lines.length, problems };
}

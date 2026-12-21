import type { LedgerRecord } from "../crew/ledger.ts";

/** A restart of the run, reconstructed from the ledger's own boot and checkpoint records. */
export interface Interruption {
  /** Time of the last record before the restart: the last sign the process was alive. */
  readonly interruptedAt: string | null;
  readonly resumedAt: string;
  readonly resumedHash: string;
  /** One entry per investigation resumed from a checkpoint. */
  readonly restored: readonly Restored[];
}

export interface Restored {
  readonly investigationId: string;
  readonly checkpoint: string;
  /** The stage that ran next, or null when none is recorded. */
  readonly stage: string | null;
  /** Stages finished before the restart that did not start again. */
  readonly notRunAgain: readonly string[];
  readonly hash: string;
}

export type OvernightEntry =
  | { readonly type: "record"; readonly record: LedgerRecord }
  | { readonly type: "interruption"; readonly interruption: Interruption };

export interface OvernightHour {
  /** The hour in UTC, as `2026-12-20T21:00Z`. */
  readonly hour: string;
  readonly entries: readonly OvernightEntry[];
}

const RESUME_BOOT = "boot (resume)";
const CHECKPOINT = /^resuming from checkpoint (\d+) \((.+)\)$/;

function hourOf(at: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}/.test(at) ? `${at.slice(0, 13)}:00Z` : "time not recorded";
}

function stagesOf(records: readonly LedgerRecord[], id: string, prefix: string): Set<string> {
  const found = new Set<string>();
  for (const record of records) {
    if (record.investigationId === id && record.stage !== null && record.message.startsWith(prefix)) found.add(record.stage);
  }
  return found;
}

function isResumeBoot(record: LedgerRecord): boolean {
  return record.kind === "system" && record.message.startsWith(RESUME_BOOT);
}

/** The checkpoints restored between one resumed boot and the next. */
function restoredOf(records: readonly LedgerRecord[], bootIndex: number): Restored[] {
  const before = records.slice(0, bootIndex);
  const rest = records.slice(bootIndex + 1);
  const nextBoot = rest.findIndex(isResumeBoot);
  const after = nextBoot === -1 ? rest : rest.slice(0, nextBoot);
  const restored: Restored[] = [];
  after.forEach((record, offset) => {
    const match = CHECKPOINT.exec(record.message);
    const id = record.investigationId;
    if (match === null || id === null) return;
    const next = after.slice(offset + 1).find((later) => later.investigationId === id && later.message === "step started");
    const started = stagesOf(after, id, "step started");
    const finished = [...stagesOf(before, id, "step finished")].filter((stage) => !started.has(stage));
    restored.push({
      investigationId: id,
      checkpoint: `${match[1] ?? "?"} (${match[2] ?? "?"})`,
      stage: next?.stage ?? null,
      notRunAgain: finished,
      hash: record.hash,
    });
  });
  return restored;
}

/** Every resumed boot in the ledger, with what is known about the checkpoint it restored. */
export function findInterruptions(records: readonly LedgerRecord[]): Map<number, Interruption> {
  const found = new Map<number, Interruption>();
  records.forEach((record, index) => {
    if (!isResumeBoot(record)) return;
    found.set(index, {
      interruptedAt: records[index - 1]?.at ?? null,
      resumedAt: record.at,
      resumedHash: record.hash,
      restored: restoredOf(records, index),
    });
  });
  return found;
}

/** The ledger as a chronological log grouped by hour, with each interruption as its own entry. */
export function groupByHour(records: readonly LedgerRecord[]): OvernightHour[] {
  const interruptions = findInterruptions(records);
  const hours: { hour: string; entries: OvernightEntry[] }[] = [];
  records.forEach((record, index) => {
    const hour = hourOf(record.at);
    let group = hours.at(-1);
    if (group?.hour !== hour) {
      group = { hour, entries: [] };
      hours.push(group);
    }
    const interruption = interruptions.get(index);
    if (interruption !== undefined) group.entries.push({ type: "interruption", interruption });
    group.entries.push({ type: "record", record });
  });
  return hours;
}

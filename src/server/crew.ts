import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { asList, asRecord, asText } from "../crew/json.ts";
import type { LedgerRecord } from "../crew/ledger.ts";

/** One handoff between two agents, as Omega's mailbox recorded it. */
export interface Handoff {
  readonly sequence: number;
  readonly thread: string;
  /** The finding the work is about, or `night` for the run's own work. */
  readonly subject: string;
  readonly stage: string;
  readonly from: string;
  readonly to: string;
  readonly content: string;
  readonly status: string;
  readonly sentAt: string;
  readonly handledAt: string | null;
  readonly answer: string | null;
  /** Ledger hashes the receiving agent cited, and how many of them exist in the ledger. */
  readonly refs: number;
  readonly refsFound: number;
}

export interface RoleSummary {
  readonly name: string;
  readonly sent: number;
  readonly handled: number;
}

export interface CrewView {
  readonly objective: string | null;
  readonly roles: readonly RoleSummary[];
  readonly handoffs: readonly Handoff[];
}

const ROLES = ["cartographer", "analyst", "experimenter", "investigator", "repairer", "verifier", "critic", "auditor"];
/** Joined the crew after the first runs were published: listed only in runs it worked in. */
const LATER_ROLES = new Set(["critic"]);

function nameOf(endpoint: unknown): string {
  return asText(asRecord(endpoint)["name"]);
}

function toHandoff(value: unknown, known: ReadonlySet<string>): Handoff {
  const delivery = asRecord(value);
  const message = asRecord(delivery["message"]);
  const ack = asRecord(delivery["acknowledgement"]);
  const thread = asText(delivery["threadId"]);
  const cut = thread.indexOf(":");
  const refs = asList(ack["evidenceRefs"]).map(asText);
  return {
    sequence: typeof delivery["sequence"] === "number" ? delivery["sequence"] : 0,
    thread,
    subject: cut < 0 ? thread : thread.slice(0, cut),
    stage: cut < 0 ? "" : thread.slice(cut + 1),
    from: nameOf(message["from"]),
    to: nameOf(message["to"]),
    content: asText(message["content"]),
    status: asText(delivery["status"]),
    sentAt: asText(delivery["createdAt"]),
    handledAt: asText(ack["at"]) || null,
    answer: asText(ack["summary"]) || null,
    refs: refs.length,
    refsFound: refs.filter((ref) => known.has(ref)).length,
  };
}

function summarise(handoffs: readonly Handoff[]): RoleSummary[] {
  return ROLES.map((name) => ({
    name,
    sent: handoffs.filter((handoff) => handoff.from === name).length,
    handled: handoffs.filter((handoff) => handoff.to === name && handoff.handledAt !== null).length,
  })).filter((role) => !LATER_ROLES.has(role.name) || role.sent + role.handled > 0);
}

function readJson(text: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return {};
  }
}

/** The lines of one of the mailbox's side files, oldest first. A torn last line reads as empty. */
function sideFile(file: string): Record<string, unknown>[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map(readJson);
}

/**
 * Every delivery in its latest state. Omega keeps a small mailbox in one file. In a longer run it
 * moves handled deliveries to `mailbox.json.archive.jsonl` and appends changes to
 * `mailbox.json.wal.jsonl`. The epoch the base file names is the one it has already absorbed.
 */
function deliveriesOf(file: string, mailbox: Record<string, unknown>): unknown[] {
  const changes = sideFile(`${file}.wal.jsonl`).filter((line) => line["epoch"] !== mailbox["walEpoch"]);
  const latest = new Map<string, unknown>();
  const all = [...sideFile(`${file}.archive.jsonl`), ...asList(mailbox["deliveries"]), ...changes.flatMap((line) => asList(line["deliveries"]))];
  for (const delivery of all) {
    const { id, threadId } = asRecord(delivery);
    latest.set(asText(id) || asText(threadId), delivery);
  }
  return [...latest.values()];
}

/** The crew's handoffs, read from the run's Omega mailbox, each checked against the ledger it cites. */
export function crewView(runDir: string, records: readonly LedgerRecord[]): CrewView {
  const file = path.join(runDir, "mailbox.json");
  if (!existsSync(file)) return { objective: null, roles: summarise([]), handoffs: [] };
  const mailbox = readJson(readFileSync(file, "utf8"));
  const known = new Set(records.map((record) => record.hash));
  const handoffs = deliveriesOf(file, mailbox)
    .map((delivery) => toHandoff(delivery, known))
    .sort((a, b) => a.sequence - b.sequence);
  const session = asRecord(asList(mailbox["sessions"])[0]);
  return { objective: asText(session["objective"]) || null, roles: summarise(handoffs), handoffs };
}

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

const ROLES = ["cartographer", "analyst", "experimenter", "investigator", "repairer", "verifier", "auditor"];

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
  }));
}

/** The crew's handoffs, read from `mailbox.json`, each checked against the ledger it cites. */
export function crewView(runDir: string, records: readonly LedgerRecord[]): CrewView {
  const file = path.join(runDir, "mailbox.json");
  if (!existsSync(file)) return { objective: null, roles: summarise([]), handoffs: [] };
  let mailbox: Record<string, unknown>;
  try {
    mailbox = asRecord(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return { objective: null, roles: summarise([]), handoffs: [] };
  }
  const known = new Set(records.map((record) => record.hash));
  const handoffs = asList(mailbox["deliveries"])
    .map((delivery) => toHandoff(delivery, known))
    .sort((a, b) => a.sequence - b.sequence);
  const session = asRecord(asList(mailbox["sessions"])[0]);
  return { objective: asText(session["objective"]) || null, roles: summarise(handoffs), handoffs };
}

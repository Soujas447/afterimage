import { createHash } from "node:crypto";
import { compareText } from "../compare.ts";
import type {
  ExecutedHistory,
  Scenario,
  Snapshot,
  TargetAdapter,
} from "../model/types.ts";
import { ImpossibleHistoryError, executeHistory } from "./execute.ts";
import type { Emitters } from "./execute.ts";
import { linearExtensions } from "./causal.ts";

/** sha256 of a string, as lowercase hex. */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Every event id a run can mention: the scenario's events and those actually delivered. */
export function eventIdsOf(scenario: Scenario, history?: ExecutedHistory): ReadonlySet<string> {
  const ids = new Set(scenario.events.map((event) => event.id));
  for (const delivery of history?.deliveries ?? []) ids.add(delivery.event.id);
  return ids;
}

function isEventId(value: unknown, eventIds: ReadonlySet<string>): boolean {
  return typeof value === "string" && eventIds.has(value);
}

/** Sorts object keys and drops fields whose value is an event id. */
export function canonical(value: unknown, eventIds: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    return value.filter((item) => !isEventId(item, eventIds)).map((item) => canonical(item, eventIds));
  }
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value)
    .filter(([, field]) => !isEventId(field, eventIds))
    .sort(([a], [b]) => compareText(a, b))
    .map(([key, field]) => [key, canonical(field, eventIds)] as const);
  return Object.fromEntries(entries);
}

interface Piece {
  readonly kind: string;
  readonly text: string;
}

function entityPieces(snapshot: Snapshot, eventIds: ReadonlySet<string>): Piece[] {
  return snapshot.entities.map((entity) => ({
    kind: entity.kind,
    text: JSON.stringify(
      canonical({ kind: entity.kind, id: entity.id, state: entity.state, fields: entity.fields }, eventIds),
    ),
  }));
}

function effectPieces(snapshot: Snapshot): Piece[] {
  return snapshot.effects.map((effect) => ({
    kind: effect.kind,
    text: JSON.stringify({ key: effect.key, kind: effect.kind }),
  }));
}

function sortedTexts(pieces: readonly Piece[]): string[] {
  return pieces.map((piece) => piece.text).sort(compareText);
}

/**
 * Canonical JSON of the entities and the multiset of effects. It ignores effect `eventId` and
 * any entity field whose value is an event id, so two orders that differ only in which event
 * touched state last still agree.
 */
export function outcomeOf(snapshot: Snapshot, eventIds: ReadonlySet<string> = new Set()): string {
  const entities = sortedTexts(entityPieces(snapshot, eventIds));
  const effects = sortedTexts(effectPieces(snapshot));
  return `{"effects":[${effects.join(",")}],"entities":[${entities.join(",")}]}`;
}

/** sha256 of `outcomeOf`. */
export function hashOutcome(snapshot: Snapshot, eventIds: ReadonlySet<string> = new Set()): string {
  return sha256Hex(outcomeOf(snapshot, eventIds));
}

function bucketise(pieces: readonly Piece[]): Map<string, string> {
  const groups = new Map<string, Piece[]>();
  for (const piece of pieces) groups.set(piece.kind, [...(groups.get(piece.kind) ?? []), piece]);
  return new Map([...groups].map(([kind, group]) => [kind, sortedTexts(group).join("|")]));
}

function differingKeys(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): string[] {
  const keys = new Set([...left.keys(), ...right.keys()]);
  return [...keys].filter((key) => left.get(key) !== right.get(key));
}

/** Entity and effect kinds whose canonical content differs between two snapshots, sorted. */
export function differingKinds(
  expected: Snapshot,
  actual: Snapshot,
  eventIds: ReadonlySet<string> = new Set(),
): string[] {
  const entityKinds = differingKeys(
    bucketise(entityPieces(expected, eventIds)),
    bucketise(entityPieces(actual, eventIds)),
  );
  const effectKinds = differingKeys(
    bucketise(effectPieces(expected)),
    bucketise(effectPieces(actual)),
  );
  return [...new Set([...entityKinds, ...effectKinds])].sort(compareText);
}

/** The outcomes reachable by delivering every event exactly once in a causally valid order. */
export interface ValidOutcomes {
  /** Distinct outcome hashes, in the order first reached. */
  readonly hashes: ReadonlySet<string>;
  /** Causally valid orders executed. */
  readonly extensions: number;
  /** True when there were more valid orders than `limit`, so the set may be incomplete. */
  readonly truncated: boolean;
}

/**
 * With `emitters`, an order that delivers an emitted event before its emitter is not a valid
 * order and is left out.
 */
export async function validOutcomes(
  adapter: TargetAdapter,
  scenario: Scenario,
  limit: number,
  emitters?: Emitters,
): Promise<ValidOutcomes> {
  const { orders, truncated } = linearExtensions(scenario.events, limit);
  const hashes = new Set<string>();
  let extensions = 0;
  for (const order of orders) {
    try {
      const history = await executeHistory(adapter, scenario, [], order, { emitters });
      hashes.add(hashOutcome(history.final, eventIdsOf(scenario, history)));
      extensions++;
    } catch (thrown) {
      if (!(thrown instanceof ImpossibleHistoryError)) throw thrown;
    }
  }
  return { hashes, extensions, truncated };
}

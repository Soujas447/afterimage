import type { Delivery, DomainEvent, Effect, Finding, Invariant, Perturbation, SourceRef, Transition } from "../model/types.ts";

/** An event as the interface draws it. `deliveries` lists the processed positions that handled it. */
export interface HistoryEvent {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly correlationId: string;
  readonly causationIds: readonly string[];
  readonly occurredAt: number;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly deliveries: readonly number[];
}

export interface HistoryDelivery {
  readonly seq: number;
  readonly eventId: string;
  readonly attempt: number;
  readonly cause: Delivery["cause"];
  readonly acknowledged: boolean;
  readonly error: string | null;
  readonly emitted: readonly string[];
  readonly transitions: readonly Transition[];
  readonly effects: readonly Effect[];
}

export interface HistoryEdge {
  readonly from: string;
  readonly to: string;
  /** `observed` comes from an identifier; `inferred` from emits seen in this history. */
  readonly kind: "observed" | "inferred";
}

export interface HistoryViolation {
  readonly invariantId: string;
  readonly deliverySeq: number;
  readonly explanation: string;
  /** The invariant's plain statement, null when the invariant is not in the run. */
  readonly statement: string | null;
  /** A transition out of a terminal state, when that is what broke the rule. */
  readonly impossible: { readonly entityKind: string; readonly entityId: string; readonly from: string; readonly to: string } | null;
}

/** The whole picture of one executed history, ordered for drawing. */
export interface HistoryView {
  readonly findingId: string;
  readonly scenarioId: string;
  readonly perturbations: readonly Perturbation[];
  /** In the order the events were created. */
  readonly events: readonly HistoryEvent[];
  /** In the order they were processed. */
  readonly deliveries: readonly HistoryDelivery[];
  readonly edges: readonly HistoryEdge[];
  readonly violations: readonly HistoryViolation[];
  readonly refs: readonly SourceRef[];
}

function toDelivery(delivery: Delivery): HistoryDelivery {
  return {
    seq: delivery.seq,
    eventId: delivery.event.id,
    attempt: delivery.attempt,
    cause: delivery.cause,
    acknowledged: delivery.acknowledged,
    error: delivery.error ?? null,
    emitted: delivery.emitted ?? [],
    transitions: delivery.transitions,
    effects: delivery.effects,
  };
}

/** Distinct events, keyed by id, with the processed positions that handled each. */
function collectEvents(deliveries: readonly Delivery[]): Map<string, { event: DomainEvent; seqs: number[] }> {
  const found = new Map<string, { event: DomainEvent; seqs: number[] }>();
  for (const delivery of deliveries) {
    const entry = found.get(delivery.event.id) ?? { event: delivery.event, seqs: [] };
    entry.seqs.push(delivery.seq);
    found.set(delivery.event.id, entry);
  }
  return found;
}

/** Creation order: logical time, then first processing, so ties are stable. */
function creationOrder(events: Map<string, { event: DomainEvent; seqs: number[] }>): HistoryEvent[] {
  return [...events.values()]
    .sort((a, b) => a.event.occurredAt - b.event.occurredAt || (a.seqs[0] ?? 0) - (b.seqs[0] ?? 0))
    .map(({ event, seqs }) => ({
      id: event.id,
      type: event.type,
      source: event.source,
      correlationId: event.correlationId,
      causationIds: event.causationIds,
      occurredAt: event.occurredAt,
      payload: event.payload,
      deliveries: seqs,
    }));
}

/** Observed edges come from `causationIds`, and from what a delivery emitted. */
function observedEdges(events: readonly HistoryEvent[], deliveries: readonly HistoryDelivery[]): HistoryEdge[] {
  const known = new Set(events.map((event) => event.id));
  const seen = new Set<string>();
  const edges: HistoryEdge[] = [];
  const add = (from: string, to: string): void => {
    const key = `${from}>${to}`;
    if (!known.has(from) || !known.has(to) || from === to || seen.has(key)) return;
    seen.add(key);
    edges.push({ from, to, kind: "observed" });
  };
  for (const event of events) for (const cause of event.causationIds) add(cause, event.id);
  for (const delivery of deliveries) for (const emitted of delivery.emitted) add(delivery.eventId, emitted);
  return edges;
}

/** Event types a handler was seen to emit in this very history: A to B. */
function emitPairs(events: readonly HistoryEvent[], deliveries: readonly HistoryDelivery[]): Map<string, Set<string>> {
  const typeOf = new Map(events.map((event) => [event.id, event.type]));
  const pairs = new Map<string, Set<string>>();
  for (const delivery of deliveries) {
    const from = typeOf.get(delivery.eventId);
    for (const emitted of delivery.emitted) {
      const to = typeOf.get(emitted);
      if (from === undefined || to === undefined) continue;
      pairs.set(to, (pairs.get(to) ?? new Set()).add(from));
    }
  }
  return pairs;
}

/**
 * An event with no recorded cause whose type is, elsewhere in this history, emitted by handling
 * some other type gets an inferred edge from the nearest earlier event of that type in the same
 * correlation. Nothing outside the run directory is consulted.
 */
function inferredEdges(events: readonly HistoryEvent[], observed: readonly HistoryEdge[], deliveries: readonly HistoryDelivery[]): HistoryEdge[] {
  const pairs = emitPairs(events, deliveries);
  const caused = new Set(observed.map((edge) => edge.to));
  const edges: HistoryEdge[] = [];
  events.forEach((event, index) => {
    const emitters = pairs.get(event.type);
    if (caused.has(event.id) || emitters === undefined) return;
    const cause = events
      .slice(0, index)
      .reverse()
      .find((candidate) => emitters.has(candidate.type) && candidate.correlationId === event.correlationId);
    if (cause !== undefined) edges.push({ from: cause.id, to: event.id, kind: "inferred" });
  });
  return edges;
}

function impossibleTransition(
  delivery: HistoryDelivery | undefined,
  invariant: Invariant | undefined,
): HistoryViolation["impossible"] {
  const rule = invariant?.rule;
  if (delivery === undefined || rule?.type !== "terminal-state") return null;
  const found = delivery.transitions.find(
    (transition) => transition.entityKind === rule.entityKind && transition.from === rule.state && transition.to !== rule.state,
  );
  if (found === undefined || found.from === null) return null;
  return { entityKind: found.entityKind, entityId: found.entityId, from: found.from, to: found.to };
}

function violationsOf(finding: Finding, deliveries: readonly HistoryDelivery[], invariants: readonly Invariant[]): HistoryViolation[] {
  return finding.minimal.violations.map((violation) => {
    const invariant = invariants.find((candidate) => candidate.id === violation.invariantId);
    const delivery = deliveries.find((candidate) => candidate.seq === violation.deliverySeq);
    return {
      invariantId: violation.invariantId,
      deliverySeq: violation.deliverySeq,
      explanation: violation.explanation,
      statement: invariant?.statement ?? null,
      impossible: impossibleTransition(delivery, invariant),
    };
  });
}

/** Reshapes a finding's executed history for drawing. Pure: the same finding gives the same view. */
export function buildHistoryView(finding: Finding, invariants: readonly Invariant[]): HistoryView {
  const deliveries = finding.history.deliveries.map(toDelivery);
  const events = creationOrder(collectEvents(finding.history.deliveries));
  const observed = observedEdges(events, deliveries);
  return {
    findingId: finding.id,
    scenarioId: finding.history.scenarioId,
    perturbations: finding.history.perturbations,
    events,
    deliveries,
    edges: [...observed, ...inferredEdges(events, observed, deliveries)],
    violations: violationsOf(finding, deliveries, invariants),
    refs: [...finding.refs, ...invariants.filter((i) => i.id === finding.invariantId).flatMap((i) => i.evidence.flatMap((e) => (e.ref === undefined ? [] : [e.ref])))],
  };
}

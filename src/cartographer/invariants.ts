import { compareRefs, compareText } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import { findSourceObservations, isLexiconTerminal } from "./terminal.ts";
import type { Observation } from "./terminal.ts";
import { findTestObservations } from "./testEvidence.ts";
import type { Evidence, HandlerInfo, Invariant } from "../model/types.ts";

const ONCE_METHODS = new Set(["refund", "charge", "capture", "pay", "transfer", "book"]);
const EFFECT_ONCE_CONFIDENCE = 0.4;
const EVIDENCE_ORDER = ["declaration", "guard", "test"];
/** Confidence by number of distinct evidence kinds. */
const CONFIDENCE_BY_KINDS = [0, 0.45, 0.75, 0.9];

function evidenceKey(item: Evidence): string {
  return `${item.kind}|${item.ref?.file ?? ""}|${item.ref?.line ?? 0}|${item.detail}`;
}

function compareEvidence(a: Evidence, b: Evidence): number {
  const order = EVIDENCE_ORDER.indexOf(a.kind) - EVIDENCE_ORDER.indexOf(b.kind);
  if (order !== 0) return order;
  return a.ref && b.ref ? compareRefs(a.ref, b.ref) : compareText(a.detail, b.detail);
}

function mergeEvidence(items: readonly Evidence[]): Evidence[] {
  const byKey = new Map<string, Evidence>();
  for (const item of items) byKey.set(evidenceKey(item), item);
  return [...byKey.values()].sort(compareEvidence);
}

function confidenceFor(evidence: readonly Evidence[]): number {
  const kinds = new Set(evidence.map((item) => item.kind)).size;
  return CONFIDENCE_BY_KINDS[Math.min(kinds, CONFIDENCE_BY_KINDS.length - 1)] ?? 0;
}

function addTo(map: Map<string, Set<string>>, key: string, value: string): void {
  map.set(key, (map.get(key) ?? new Set()).add(value));
}

/** Which entity kinds each state is known to belong to, from observations and handler writes. */
function kindsByState(
  observations: readonly Observation[],
  handlers: readonly HandlerInfo[],
): Map<string, Set<string>> {
  const known = new Map<string, Set<string>>();
  for (const obs of observations) {
    if (obs.kind !== null) addTo(known, obs.state, obs.kind);
  }
  for (const write of handlers.flatMap((handler) => handler.writes)) {
    if (write.entityKind !== null) addTo(known, write.state, write.entityKind);
  }
  return known;
}

/** Fills in an unknown kind only when exactly one kind is known for that state. */
function resolveKinds(
  observations: readonly Observation[],
  handlers: readonly HandlerInfo[],
): { kind: string; state: string; evidence: Evidence }[] {
  const known = kindsByState(observations, handlers);
  return observations.flatMap((obs) => {
    const options = known.get(obs.state);
    const kind = obs.kind ?? (options?.size === 1 ? [...options][0] : undefined);
    return kind === undefined ? [] : [{ kind, state: obs.state, evidence: obs.evidence }];
  });
}

function terminalInvariant(kind: string, state: string, items: readonly Evidence[]): Invariant {
  const evidence = mergeEvidence(items);
  return {
    id: `terminal-state:${kind}:${state}`,
    rule: { type: "terminal-state", entityKind: kind, state },
    statement: `Once a ${kind} reaches "${state}" it never changes state.`,
    origin: "inferred",
    confidence: confidenceFor(evidence),
    evidence,
  };
}

function terminalInvariants(
  observations: readonly { kind: string; state: string; evidence: Evidence }[],
): Invariant[] {
  const groups = new Map<string, { kind: string; state: string; items: Evidence[] }>();
  for (const obs of observations) {
    const key = `${obs.kind}\u0000${obs.state}`;
    const group = groups.get(key) ?? { kind: obs.kind, state: obs.state, items: [] };
    group.items.push(obs.evidence);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => terminalInvariant(g.kind, g.state, g.items));
}

function candidateStates(
  observations: readonly Observation[],
  handlers: readonly HandlerInfo[],
): Set<string> {
  const written = handlers.flatMap((handler) => handler.writes.map((write) => write.state));
  return new Set([...observations.map((obs) => obs.state), ...written.filter(isLexiconTerminal)]);
}

function effectInvariants(handlers: readonly HandlerInfo[]): Invariant[] {
  const byKind = new Map<string, Evidence[]>();
  for (const effect of handlers.flatMap((handler) => handler.effects)) {
    const method = effect.kind.slice(effect.kind.lastIndexOf(".") + 1);
    if (!ONCE_METHODS.has(method)) continue;
    const detail = `${effect.kind} is called from handler code`;
    byKind.set(effect.kind, [...(byKind.get(effect.kind) ?? []), { kind: "declaration", detail, ref: effect.ref }]);
  }
  return [...byKind].map(([kind, items]) => ({
    id: `effect-once:${kind}`,
    rule: { type: "effect-once", effectKind: kind },
    statement: `${kind} happens at most once for the same business key.`,
    origin: "inferred",
    confidence: EFFECT_ONCE_CONFIDENCE,
    evidence: mergeEvidence(items),
  }));
}

/** Candidate invariants inferred from declarations, guards, tests and effect calls. */
export function inferInvariants(
  units: readonly SourceUnit[],
  handlers: readonly HandlerInfo[],
): Invariant[] {
  const sourceObservations = findSourceObservations(units.filter((unit) => !unit.isTest));
  const candidates = candidateStates(sourceObservations, handlers);
  const testObservations = findTestObservations(units.filter((unit) => unit.isTest), candidates);
  const resolved = resolveKinds([...sourceObservations, ...testObservations], handlers);
  return [...terminalInvariants(resolved), ...effectInvariants(handlers)].sort((a, b) =>
    compareText(a.id, b.id),
  );
}

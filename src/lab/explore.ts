import { compareText } from "../compare.ts";
import type {
  DomainEvent,
  ExecutedHistory,
  Experiment,
  Invariant,
  Perturbation,
  Scenario,
  Snapshot,
  TargetAdapter,
  Violation,
} from "../model/types.ts";
import { linearExtensions } from "./causal.ts";
import { emittersOf, executeHistory, planSchedule } from "./execute.ts";
import type { Emitters } from "./execute.ts";
import { eventIdsOf, hashOutcome, sha256Hex, validOutcomes } from "./outcome.ts";
import type { ValidOutcomes } from "./outcome.ts";
import { checkInvariants } from "./oracle.ts";

/** Candidates `neighbourhood` returns unless told otherwise. */
export const DEFAULT_BUDGET = 200;
/** Valid orders executed to learn the valid outcomes. */
export const DEFAULT_EXTENSION_LIMIT = 120;
/** Times an experiment is run again to see whether it reproduces. */
export const REPRODUCTIONS = 3;

/** One history to try: perturbations applied to a legal order (the nominal one when absent). */
export interface Candidate {
  readonly perturbations: readonly Perturbation[];
  readonly order?: readonly string[];
}

/** Everything an experiment is judged against. */
export interface LabContext {
  readonly adapter: TargetAdapter;
  readonly scenario: Scenario;
  readonly invariants: readonly Invariant[];
  readonly valid: ValidOutcomes;
  /** Final snapshot of the nominal run. */
  readonly expected: Snapshot;
  /** The nominal run itself. */
  readonly nominal: ExecutedHistory;
  /** Which scenario events handlers emit in the nominal run. */
  readonly emitters: Emitters;
}

export interface ContextOptions {
  readonly invariants?: readonly Invariant[];
  readonly extensionLimit?: number;
}

export async function createContext(
  adapter: TargetAdapter,
  scenario: Scenario,
  options: ContextOptions = {},
): Promise<LabContext> {
  const limit = options.extensionLimit ?? DEFAULT_EXTENSION_LIMIT;
  const nominal = await executeHistory(adapter, scenario, []);
  const emitters = emittersOf(scenario, nominal);
  const valid = await validOutcomes(adapter, scenario, limit, emitters);
  return {
    adapter,
    scenario,
    invariants: options.invariants ?? adapter.statedInvariants,
    valid,
    expected: nominal.final,
    nominal,
    emitters,
  };
}

/** One execution of a candidate, judged but not yet repeated. */
export interface Evaluation {
  readonly history: ExecutedHistory;
  readonly violations: readonly Violation[];
  readonly diverged: boolean;
  readonly outcomeHash: string;
}

export async function evaluate(context: LabContext, candidate: Candidate): Promise<Evaluation> {
  const { adapter, scenario } = context;
  const history = await executeHistory(adapter, scenario, candidate.perturbations, candidate.order, {
    emitters: context.emitters,
  });
  const outcomeHash = hashOutcome(history.final, eventIdsOf(scenario, history));
  return {
    history,
    violations: checkInvariants(history, context.invariants),
    diverged: !context.valid.hashes.has(outcomeHash),
    outcomeHash,
  };
}

function signature(scenario: Scenario, candidate: Candidate): string {
  const plan = planSchedule(scenario, candidate.perturbations, candidate.order);
  return JSON.stringify([
    plan.items.map((item) => item.event.id),
    [...plan.crashes].sort(compareText),
    [...plan.crashAfter].sort(([a], [b]) => compareText(a, b)),
  ]);
}

/** What the nominal run showed, which decides what else is worth trying. */
export interface NominalFacts {
  /** Outside effects each event's first delivery performed, by event id. */
  readonly effectCounts: Readonly<Record<string, number>>;
}

/** The effect counts of a nominal run: each event's first delivery. */
export function nominalFacts(nominal: ExecutedHistory): NominalFacts {
  const effectCounts: Record<string, number> = {};
  for (const delivery of nominal.deliveries) {
    effectCounts[delivery.event.id] ??= delivery.effects.length;
  }
  return { effectCounts };
}

function crashesAfterEffects(eventId: string, effects: number): Perturbation[] {
  return Array.from({ length: effects }, (_, index): Perturbation => ({
    type: "crash-after-effect",
    eventId,
    effectIndex: index + 1,
  }));
}

function singlePerturbations(ids: readonly string[], facts?: NominalFacts): Perturbation[] {
  return ids.flatMap((eventId, index): Perturbation[] => [
    ...ids
      .slice(index)
      .map((afterEventId): Perturbation => ({ type: "duplicate", eventId, afterEventId })),
    ...ids
      .slice(index + 1)
      .map((afterEventId): Perturbation => ({ type: "delay", eventId, afterEventId })),
    ...ids
      .slice(0, index)
      .map((beforeEventId): Perturbation => ({ type: "reorder", eventId, beforeEventId })),
    { type: "crash-before-ack", eventId },
    ...crashesAfterEffects(eventId, facts?.effectCounts[eventId] ?? 0),
  ]);
}

function* pairsOf(singles: readonly Perturbation[]): Generator<Candidate> {
  for (let first = 0; first < singles.length; first++) {
    for (let second = first + 1; second < singles.length; second++) {
      const a = singles[first];
      const b = singles[second];
      if (a !== undefined && b !== undefined) yield { perturbations: [a, b] };
    }
  }
}

const ORDERING_LIMIT = 24;

/**
 * The histories worth trying, most informative first: every single perturbation, every legal
 * ordering other than the nominal one (an invariant can break in a perfectly legal order), then
 * pairs of perturbations. Histories that schedule identically are kept once, preferring the
 * unperturbed ordering. At most `budget` are returned. The result depends only on the scenario
 * and `facts`. With the nominal run's facts, every point at which a handler could crash between
 * two of its outside effects is tried as well.
 */
export function neighbourhood(
  scenario: Scenario,
  budget: number = DEFAULT_BUDGET,
  facts?: NominalFacts,
): Candidate[] {
  const seen = new Set<string>();
  const isNew = (candidate: Candidate): boolean => {
    const key = signature(scenario, candidate);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  isNew({ perturbations: [] });
  const orderings = linearExtensions(scenario.events, ORDERING_LIMIT)
    .orders.map((order): Candidate => ({ perturbations: [], order }))
    .filter(isNew);
  const singles = singlePerturbations(scenario.events.map((event) => event.id), facts);
  const result = [
    ...singles.map((p): Candidate => ({ perturbations: [p] })).filter(isNew),
    ...orderings,
  ];
  for (const pair of pairsOf(singles)) {
    if (result.length >= budget) break;
    if (isNew(pair)) result.push(pair);
  }
  return result.slice(0, budget);
}

function describe(perturbation: Perturbation, typeOf: (id: string) => string): string {
  switch (perturbation.type) {
    case "duplicate":
      return `${typeOf(perturbation.eventId)} is delivered a second time after ${typeOf(perturbation.afterEventId)}`;
    case "delay":
      return `${typeOf(perturbation.eventId)} is delayed until after ${typeOf(perturbation.afterEventId)}`;
    case "reorder":
      return `${typeOf(perturbation.eventId)} arrives before ${typeOf(perturbation.beforeEventId)}`;
    case "crash-before-ack":
      return `the ${typeOf(perturbation.eventId)} handler crashes after saving state but before acknowledging`;
    case "crash-after-effect":
      return `the ${typeOf(perturbation.eventId)} handler crashes right after outside effect ${perturbation.effectIndex}`;
  }
}

function hypothesisFor(scenario: Scenario, candidate: Candidate): string {
  const types = new Map<string, DomainEvent["type"]>(scenario.events.map((e) => [e.id, e.type]));
  const typeOf = (id: string): string => types.get(id) ?? id;
  const clauses = candidate.perturbations.map((p) => describe(p, typeOf));
  if (candidate.order !== undefined) {
    clauses.unshift(`events arrive in the legal order ${candidate.order.map(typeOf).join(", ")}`);
  }
  const condition = clauses.length > 0 ? clauses.join(" and ") : "events arrive in the nominal order";
  return `If ${condition}, an invariant may break or the final state may match no valid ordering.`;
}

function fingerprint(evaluation: Evaluation): string {
  return JSON.stringify([evaluation.outcomeHash, evaluation.violations]);
}

async function countMatches(
  context: LabContext,
  candidate: Candidate,
  first: Evaluation,
): Promise<number> {
  let matched = 0;
  for (let run = 0; run < REPRODUCTIONS; run++) {
    const again = await evaluate(context, candidate);
    if (fingerprint(again) === fingerprint(first)) matched++;
  }
  return matched;
}

/** An experiment, its full history, and the candidate that produced them. */
export interface ExperimentRun {
  readonly experiment: Experiment;
  readonly history: ExecutedHistory;
  readonly candidate: Candidate;
}

/** Runs a candidate once, then three more times to see whether it reproduces. */
export async function runExperiment(
  context: LabContext,
  candidate: Candidate,
): Promise<ExperimentRun> {
  const first = await evaluate(context, candidate);
  const matched = await countMatches(context, candidate, first);
  const id = sha256Hex(JSON.stringify([context.scenario.id, candidate])).slice(0, 12);
  const experiment: Experiment = {
    id: `exp-${id}`,
    scenarioId: context.scenario.id,
    hypothesis: hypothesisFor(context.scenario, candidate),
    perturbations: candidate.perturbations,
    expected: context.expected,
    actual: first.history.final,
    violations: first.violations,
    diverged: first.diverged,
    reproductions: { attempted: REPRODUCTIONS, matched },
    outcomeHash: first.outcomeHash,
  };
  return { experiment, history: first.history, candidate };
}

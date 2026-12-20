import type { Perturbation, Scenario } from "../model/types.ts";
import { linearExtensions } from "./causal.ts";
import { skipReason } from "./execute.ts";
import { evaluate, runExperiment } from "./explore.ts";
import type { Candidate, ExperimentRun, LabContext } from "./explore.ts";

const ORDER_SEARCH_LIMIT = 200;

/** What must keep happening: a named invariant breaking, or (null) divergence alone. */
export interface Target {
  readonly invariantId: string | null;
}

function withOrder(perturbations: readonly Perturbation[], order?: readonly string[]): Candidate {
  return order === undefined ? { perturbations } : { perturbations, order };
}

/** Number of event pairs an order swaps relative to the nominal order. */
function distanceFromNominal(nominal: readonly string[], order: readonly string[]): number {
  const rank = new Map(nominal.map((id, index) => [id, index]));
  let swaps = 0;
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      if ((rank.get(order[i] ?? "") ?? 0) > (rank.get(order[j] ?? "") ?? 0)) swaps++;
    }
  }
  return swaps;
}

/** Orders nearer the nominal one than `order`, nearest first, ending with the nominal order. */
function nearerOrders(scenario: Scenario, order: readonly string[]): (readonly string[] | undefined)[] {
  const nominal = scenario.events.map((event) => event.id);
  const limit = distanceFromNominal(nominal, order);
  const nearer = linearExtensions(scenario.events, ORDER_SEARCH_LIMIT)
    .orders.map((candidate) => ({ candidate, distance: distanceFromNominal(nominal, candidate) }))
    .filter(({ distance }) => distance > 0 && distance < limit)
    .sort((a, b) => a.distance - b.distance)
    .map(({ candidate }) => candidate);
  return [undefined, ...nearer];
}

function* reductions(scenario: Scenario, current: Candidate): Generator<Candidate> {
  for (let skip = 0; skip < current.perturbations.length; skip++) {
    const rest = current.perturbations.filter((_, index) => index !== skip);
    yield withOrder(rest, current.order);
  }
  if (current.order === undefined) return;
  for (const order of nearerOrders(scenario, current.order)) {
    yield withOrder(current.perturbations, order);
  }
}

/** A reduction that is an impossible or unsupported history does not hold. */
async function holds(context: LabContext, candidate: Candidate, target: Target): Promise<boolean> {
  try {
    const evaluation = await evaluate(context, candidate);
    return target.invariantId === null
      ? evaluation.diverged
      : evaluation.violations.some((violation) => violation.invariantId === target.invariantId);
  } catch (thrown) {
    if (skipReason(thrown) === null) throw thrown;
    return false;
  }
}

async function reduceOnce(
  context: LabContext,
  current: Candidate,
  target: Target,
): Promise<Candidate | null> {
  for (const next of reductions(context.scenario, current)) {
    if (await holds(context, next, target)) return next;
  }
  return null;
}

/**
 * Greedily drops perturbations, and moves the order towards the nominal one, for as long as the
 * target still holds. The result is 1-minimal: removing any single perturbation, or taking any
 * nearer order, loses the target. Returns the re-run, reproduced experiment.
 */
export async function minimise(
  context: LabContext,
  start: Candidate,
  target: Target,
): Promise<ExperimentRun> {
  let current = start;
  let next = await reduceOnce(context, current, target);
  while (next !== null) {
    current = next;
    next = await reduceOnce(context, current, target);
  }
  return runExperiment(context, current);
}

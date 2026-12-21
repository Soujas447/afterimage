import type {
  ExecutedHistory,
  Experiment,
  Finding,
  Invariant,
  InvariantRule,
  Scenario,
  SourceRef,
  TargetAdapter,
  Verdict,
} from "../model/types.ts";
import { compareText } from "../compare.ts";
import { consolidate } from "./consolidate.ts";
import type { LocatedFinding } from "./consolidate.ts";
import { describeDifference, firstDifference } from "./difference.ts";
import type { Difference } from "./difference.ts";
import { skipReason } from "./execute.ts";
import type { SkipReason } from "./execute.ts";
import { createContext, neighbourhood, nominalFacts, runExperiment } from "./explore.ts";
import type { Candidate, ContextOptions, ExperimentRun, LabContext } from "./explore.ts";
import { minimise } from "./minimise.ts";
import { judge } from "./oracle.ts";
import { differingKinds, eventIdsOf, sha256Hex } from "./outcome.ts";

/** Why experiments belong together. */
interface Membership {
  readonly key: string;
  readonly invariant: Invariant | null;
  readonly title: string;
  /** The event type whose handler broke the invariant or produced the divergence. */
  readonly responsible: string;
}


interface Group extends Membership {
  readonly runs: ExperimentRun[];
}

function ruleKind(rule: InvariantRule): string {
  return rule.type === "terminal-state" ? rule.entityKind : rule.effectKind;
}

function eventTypeAt(history: ExecutedHistory, seq: number): string {
  return history.deliveries[seq]?.event.type ?? "unknown";
}

/** The groups a run with violations falls into: invariant, entity kind and responsible event type. */
function violationMemberships(context: LabContext, run: ExperimentRun): Membership[] {
  const found = new Map<string, Membership>();
  for (const violation of run.experiment.violations) {
    const invariant = context.invariants.find((item) => item.id === violation.invariantId);
    if (invariant === undefined) continue;
    const kind = ruleKind(invariant.rule);
    const type = eventTypeAt(run.history, violation.deliverySeq);
    const key = JSON.stringify(["violation", invariant.id, kind, type]);
    const title = `${invariant.statement} Broken on ${kind} while handling ${type}.`;
    found.set(key, { key, invariant, title, responsible: type });
  }
  return [...found.values()];
}

/** The event type of the last delivery that touched one of the differing kinds. */
function deliveringType(history: ExecutedHistory, kinds: readonly string[]): string {
  const touched = history.deliveries.findLast(
    (delivery) =>
      delivery.transitions.some((t) => kinds.includes(t.entityKind)) ||
      delivery.effects.some((effect) => kinds.includes(effect.kind)),
  );
  return touched?.event.type ?? "unknown";
}

/**
 * The event type whose handler failed to emit an event it emits in the nominal run, so that the
 * event was never delivered. The failure is that handler's, not that of whoever touched state last.
 */
function lostEmitterType(context: LabContext, history: ExecutedHistory): string | null {
  const delivered = new Set(history.deliveries.map((delivery) => delivery.event.id));
  const typeOf = new Map(context.scenario.events.map((event) => [event.id, event.type]));
  for (const event of context.scenario.events) {
    const emitter = context.emitters.get(event.id);
    if (emitter !== undefined && !delivered.has(event.id)) return typeOf.get(emitter) ?? null;
  }
  return null;
}

/**
 * The event type held responsible for a divergence: the handler that failed to emit an event, or
 * else the one that last touched the first differing kind. When nothing in the run touched it (it
 * was never created), the handler that touches it in the nominal run.
 */
function responsibleFor(context: LabContext, run: ExperimentRun, difference: Difference | null): string {
  const lost = lostEmitterType(context, run.history);
  if (lost !== null) return lost;
  const ids = eventIdsOf(context.scenario, run.history);
  const kinds = difference === null ? differingKinds(context.expected, run.history.final, ids) : [difference.kind];
  const touching = deliveringType(run.history, kinds);
  return touching === "unknown" ? deliveringType(context.nominal, kinds) : touching;
}

/** The group of a run that diverges without breaking any invariant. */
function divergenceMembership(context: LabContext, run: ExperimentRun): Membership {
  const ids = eventIdsOf(context.scenario, run.history);
  const unanimous = context.valid.hashes.size <= 1;
  const difference = firstDifference(context.expected, run.history.final, ids, unanimous);
  const type = responsibleFor(context, run, difference);
  const title = difference?.text ?? describeDifference(context.expected, run.history.final, ids, unanimous);
  return { key: JSON.stringify(["divergence", type]), invariant: null, title, responsible: type };
}

function membershipsOf(context: LabContext, run: ExperimentRun): Membership[] {
  if (run.experiment.violations.length > 0) return violationMemberships(context, run);
  return run.experiment.diverged ? [divergenceMembership(context, run)] : [];
}

function groupRuns(context: LabContext, runs: readonly ExperimentRun[]): Group[] {
  const groups = new Map<string, Group>();
  for (const run of runs) {
    for (const membership of membershipsOf(context, run)) {
      const group = groups.get(membership.key) ?? { ...membership, runs: [] };
      group.runs.push(run);
      groups.set(membership.key, group);
    }
  }
  return [...groups.values()];
}

function compareSize(a: ExperimentRun, b: ExperimentRun): number {
  return (
    a.experiment.perturbations.length - b.experiment.perturbations.length ||
    a.history.deliveries.length - b.history.deliveries.length ||
    compareText(a.experiment.id, b.experiment.id)
  );
}

/** Judges the minimal experiment. A trusted break that did not reproduce 3/3 is not confirmed. */
function verdictOf(context: LabContext, invariant: Invariant | null, run: ExperimentRun): Verdict | null {
  const { experiment } = run;
  const violations =
    invariant === null
      ? experiment.violations
      : experiment.violations.filter((violation) => violation.invariantId === invariant.id);
  const verdict = judge(violations, context.invariants, experiment.diverged, context.valid.hashes.size);
  const { attempted, matched } = experiment.reproductions;
  return verdict === "confirmed" && matched < attempted ? "needs-review" : verdict;
}

function refsOf(invariant: Invariant | null): SourceRef[] {
  return (invariant?.evidence ?? []).flatMap((item) => (item.ref === undefined ? [] : [item.ref]));
}

async function findingFor(context: LabContext, group: Group): Promise<LocatedFinding | null> {
  const smallest = [...group.runs].sort(compareSize)[0];
  if (smallest === undefined) return null;
  const minimal = await minimise(context, smallest.candidate, {
    invariantId: group.invariant?.id ?? null,
  });
  const verdict = verdictOf(context, group.invariant, minimal);
  if (verdict === null) return null;
  const related = new Set(group.runs.map((run) => run.experiment.id));
  related.delete(minimal.experiment.id);
  const finding: Finding = {
    id: `finding-${sha256Hex(JSON.stringify([context.scenario.id, group.key])).slice(0, 12)}`,
    verdict,
    title: group.title,
    invariantId: group.invariant?.id ?? null,
    minimal: minimal.experiment,
    history: minimal.history,
    related: [...related],
    refs: refsOf(group.invariant),
  };
  return { finding, responsible: group.responsible };
}

/**
 * One finding per group of experiments, each built from the group's smallest history after
 * minimising it. Violations group by invariant, entity kind and the event type being handled;
 * divergence alone groups by the delivering event type.
 */
export async function buildLocatedFindings(
  context: LabContext,
  runs: readonly ExperimentRun[],
): Promise<LocatedFinding[]> {
  const located: LocatedFinding[] = [];
  for (const group of groupRuns(context, runs)) {
    const finding = await findingFor(context, group);
    if (finding !== null) located.push(finding);
  }
  return located;
}

/** `buildLocatedFindings` without the responsible event types. */
export async function buildFindings(
  context: LabContext,
  runs: readonly ExperimentRun[],
): Promise<Finding[]> {
  return (await buildLocatedFindings(context, runs)).map((located) => located.finding);
}

export interface InvestigateOptions extends ContextOptions {
  /** Most histories to try. */
  readonly budget?: number;
}

/** What exploring one scenario produced. */
export interface ScenarioExploration {
  readonly located: readonly LocatedFinding[];
  /** The nominal history and every history of an experiment that ran. */
  readonly histories: readonly ExecutedHistory[];
  /** Experiments run: candidates that were neither impossible nor unsupported. */
  readonly experiments: readonly Experiment[];
  readonly skipped: Readonly<Record<SkipReason, number>>;
}

async function tryExperiment(
  context: LabContext,
  candidate: Candidate,
): Promise<ExperimentRun | SkipReason> {
  try {
    return await runExperiment(context, candidate);
  } catch (thrown) {
    const reason = skipReason(thrown);
    if (reason === null) throw thrown;
    return reason;
  }
}

/**
 * Runs the neighbourhood of a scenario. A candidate whose history is impossible, or that asks the
 * world for a crash it cannot simulate, is skipped and counted, never run.
 */
export async function exploreScenario(
  adapter: TargetAdapter,
  scenario: Scenario,
  options: InvestigateOptions = {},
): Promise<ScenarioExploration> {
  const context = await createContext(adapter, scenario, options);
  const candidates = neighbourhood(scenario, options.budget, nominalFacts(context.nominal));
  const histories: ExecutedHistory[] = [context.nominal];
  const interesting: ExperimentRun[] = [];
  const skipped = { impossible: 0, unsupported: 0 };
  const experiments: Experiment[] = [];
  for (const candidate of candidates) {
    const result = await tryExperiment(context, candidate);
    if (typeof result === "string") {
      skipped[result]++;
      continue;
    }
    experiments.push(result.experiment);
    histories.push(result.history);
    if (result.experiment.diverged || result.experiment.violations.length > 0) interesting.push(result);
  }
  const located = await buildLocatedFindings(context, interesting);
  return { located, histories, experiments, skipped };
}

/** Explores the neighbourhood of a scenario and reports what broke. */
export async function investigate(
  adapter: TargetAdapter,
  scenario: Scenario,
  options: InvestigateOptions = {},
): Promise<Finding[]> {
  return consolidate((await exploreScenario(adapter, scenario, options)).located);
}

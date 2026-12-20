import type {
  ExecutedHistory,
  Finding,
  Invariant,
  InvariantRule,
  Scenario,
  SourceRef,
  TargetAdapter,
  Verdict,
} from "../model/types.ts";
import { createContext, neighbourhood, runExperiment } from "./explore.ts";
import type { ContextOptions, ExperimentRun, LabContext } from "./explore.ts";
import { minimise } from "./minimise.ts";
import { judge } from "./oracle.ts";
import { differingKinds, eventIdsOf, sha256Hex } from "./outcome.ts";

/** Why experiments belong together. */
interface Membership {
  readonly key: string;
  readonly invariant: Invariant | null;
  readonly title: string;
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
    found.set(key, { key, invariant, title });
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

/** The group of a run that diverges without breaking any invariant. */
function divergenceMembership(context: LabContext, run: ExperimentRun): Membership {
  const ids = eventIdsOf(context.scenario, run.history);
  const kinds = differingKinds(context.expected, run.history.final, ids);
  const type = deliveringType(run.history, kinds);
  const key = JSON.stringify(["divergence", type, kinds]);
  const title = `The final ${kinds.join(", ")} state matches no valid ordering after ${type} is delivered.`;
  return { key, invariant: null, title };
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
    (a.experiment.id < b.experiment.id ? -1 : a.experiment.id > b.experiment.id ? 1 : 0)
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

async function findingFor(context: LabContext, group: Group): Promise<Finding | null> {
  const smallest = [...group.runs].sort(compareSize)[0];
  if (smallest === undefined) return null;
  const minimal = await minimise(context, smallest.candidate, {
    invariantId: group.invariant?.id ?? null,
  });
  const verdict = verdictOf(context, group.invariant, minimal);
  if (verdict === null) return null;
  const related = new Set(group.runs.map((run) => run.experiment.id));
  related.delete(minimal.experiment.id);
  return {
    id: `finding-${sha256Hex(JSON.stringify([context.scenario.id, group.key])).slice(0, 12)}`,
    verdict,
    title: group.title,
    invariantId: group.invariant?.id ?? null,
    minimal: minimal.experiment,
    history: minimal.history,
    related: [...related],
    refs: refsOf(group.invariant),
  };
}

/**
 * One finding per group of experiments, each built from the group's smallest history after
 * minimising it. Violations group by invariant, entity kind and the event type being handled;
 * divergence alone groups by the delivering event type and the differing kinds.
 */
export async function buildFindings(
  context: LabContext,
  runs: readonly ExperimentRun[],
): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const group of groupRuns(context, runs)) {
    const finding = await findingFor(context, group);
    if (finding !== null) findings.push(finding);
  }
  return findings;
}

export interface InvestigateOptions extends ContextOptions {
  /** Most histories to try. */
  readonly budget?: number;
}

/** Explores the neighbourhood of a scenario and reports what broke. */
export async function investigate(
  adapter: TargetAdapter,
  scenario: Scenario,
  options: InvestigateOptions = {},
): Promise<Finding[]> {
  const context = await createContext(adapter, scenario, options);
  const interesting: ExperimentRun[] = [];
  for (const candidate of neighbourhood(scenario, options.budget)) {
    const run = await runExperiment(context, candidate);
    if (run.experiment.diverged || run.experiment.violations.length > 0) interesting.push(run);
  }
  return buildFindings(context, interesting);
}

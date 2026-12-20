import type { Finding } from "../model/types.ts";

/** A finding with the event type held responsible for it. */
export interface LocatedFinding {
  readonly finding: Finding;
  readonly responsible: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Smaller means fewer perturbations, then fewer deliveries, then the lower experiment id. */
function compareSize(a: Finding, b: Finding): number {
  return (
    a.minimal.perturbations.length - b.minimal.perturbations.length ||
    a.history.deliveries.length - b.history.deliveries.length ||
    compareText(a.minimal.id, b.minimal.id)
  );
}

/** One problem is one invariant broken (or none, for divergence) while one event type is handled. */
function problemKey(located: LocatedFinding): string {
  return JSON.stringify([located.finding.invariantId, located.responsible]);
}

function mergeGroup(group: readonly LocatedFinding[]): Finding | null {
  const sorted = group.map((located) => located.finding).sort(compareSize);
  const [smallest] = sorted;
  if (smallest === undefined) return null;
  const related = new Set(sorted.flatMap((finding) => [finding.minimal.id, ...finding.related]));
  related.delete(smallest.minimal.id);
  return { ...smallest, related: [...related] };
}

/**
 * One finding per problem. Findings with the same invariant and responsible event type merge, and
 * the smallest is kept. A divergence whose responsible event type also breaks an invariant is the
 * same problem seen less clearly, so it is dropped; the other divergences merge by responsible
 * event type alone. Input order decides output order.
 */
export function consolidate(located: readonly LocatedFinding[]): Finding[] {
  const broken = new Set(
    located.filter((item) => item.finding.invariantId !== null).map((item) => item.responsible),
  );
  const groups = new Map<string, LocatedFinding[]>();
  for (const item of located) {
    if (item.finding.invariantId === null && broken.has(item.responsible)) continue;
    const key = problemKey(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].flatMap((group) => mergeGroup(group) ?? []);
}

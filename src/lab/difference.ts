import type { Entity, Snapshot } from "../model/types.ts";
import { canonical } from "./outcome.ts";

/** What differs first between two final states, and the kind of entity or effect it concerns. */
export interface Difference {
  readonly text: string;
  readonly kind: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function entityName(entity: Pick<Entity, "kind" | "id">): string {
  return `${entity.kind} ${entity.id}`;
}

function plural(count: number): string {
  return `${count} time${count === 1 ? "" : "s"}`;
}

function fieldsOf(entity: Entity, ids: ReadonlySet<string>): Record<string, unknown> {
  return canonical(entity.fields, ids) as Record<string, unknown>;
}

function firstFieldDifference(
  expected: Entity,
  actual: Entity,
  ids: ReadonlySet<string>,
): { field: string; expected: unknown; actual: unknown } | null {
  const left = fieldsOf(expected, ids);
  const right = fieldsOf(actual, ids);
  const names = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort(compareText);
  const field = names.find((name) => JSON.stringify(left[name]) !== JSON.stringify(right[name]));
  return field === undefined ? null : { field, expected: left[field], actual: right[field] };
}

function entitySentence(
  expected: Entity | undefined,
  actual: Entity | undefined,
  ids: ReadonlySet<string>,
  reference: string,
): string | null {
  if (expected === undefined && actual !== undefined) {
    return `${entityName(actual)} ends "${actual.state}"; ${reference} never creates it`;
  }
  if (expected !== undefined && actual === undefined) {
    return `${entityName(expected)} is never created; ${reference} ends "${expected.state}"`;
  }
  if (expected === undefined || actual === undefined) return null;
  if (expected.state !== actual.state) {
    return `${entityName(actual)} ends "${actual.state}"; ${reference} ends "${expected.state}"`;
  }
  const field = firstFieldDifference(expected, actual, ids);
  if (field === null) return null;
  const [now, then] = [field.actual, field.expected].map((value) => JSON.stringify(value) ?? "unset");
  return `${entityName(actual)} ends with ${field.field} ${now}; ${reference} ends with ${field.field} ${then}`;
}

function entityDifference(
  expected: Snapshot,
  actual: Snapshot,
  ids: ReadonlySet<string>,
  reference: string,
): Difference | null {
  const left = new Map(expected.entities.map((entity) => [entityName(entity), entity]));
  const right = new Map(actual.entities.map((entity) => [entityName(entity), entity]));
  const names = [...new Set([...left.keys(), ...right.keys()])].sort(compareText);
  for (const name of names) {
    const [before, after] = [left.get(name), right.get(name)];
    const text = entitySentence(before, after, ids, reference);
    const kind = (after ?? before)?.kind;
    if (text !== null && kind !== undefined) return { text, kind };
  }
  return null;
}

function effectCounts(snapshot: Snapshot): Map<string, number> {
  const counts = new Map<string, number>();
  for (const effect of snapshot.effects) {
    const name = JSON.stringify([effect.kind, effect.key]);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

function effectDifference(expected: Snapshot, actual: Snapshot, reference: string): Difference | null {
  const left = effectCounts(expected);
  const right = effectCounts(actual);
  const names = [...new Set([...left.keys(), ...right.keys()])].sort(compareText);
  const name = names.find((candidate) => (left.get(candidate) ?? 0) !== (right.get(candidate) ?? 0));
  if (name === undefined) return null;
  const [kind, key] = JSON.parse(name) as [string, string];
  const happens = plural(right.get(name) ?? 0);
  return { kind, text: `effect ${kind} ${key} happens ${happens}; ${reference} has it ${plural(left.get(name) ?? 0)}` };
}

/**
 * What differs first between a final state and the expected one: the first differing entity (by
 * kind, then id) or, when the entities agree, the first differing effect. Null when they agree.
 * When the valid orderings disagree (`unanimous` false) the expected state is only the nominal
 * ordering's.
 */
export function firstDifference(
  expected: Snapshot,
  actual: Snapshot,
  ids: ReadonlySet<string>,
  unanimous: boolean,
): Difference | null {
  const reference = unanimous ? "every valid ordering" : "the nominal ordering";
  return entityDifference(expected, actual, ids, reference) ?? effectDifference(expected, actual, reference);
}

/** One sentence for `firstDifference`, e.g. `order o-1 ends "paid"; every valid ordering ends "delivered"`. */
export function describeDifference(
  expected: Snapshot,
  actual: Snapshot,
  ids: ReadonlySet<string>,
  unanimous: boolean,
): string {
  return firstDifference(expected, actual, ids, unanimous)?.text ?? "the final state matches no valid ordering";
}

import type { Evidence, Invariant, InvariantRule } from "../model/types.ts";

function evidenceKey(item: Evidence): string {
  return `${item.kind}|${item.ref?.file ?? ""}|${item.ref?.line ?? 0}|${item.detail}`;
}

/** The evidence without repeats, in first-seen order. */
export function dedupeEvidence(items: readonly Evidence[]): Evidence[] {
  const byKey = new Map<string, Evidence>();
  for (const item of items) byKey.set(evidenceKey(item), item);
  return [...byKey.values()];
}

function ruleKey(rule: InvariantRule): string {
  return rule.type === "terminal-state"
    ? JSON.stringify([rule.type, rule.entityKind, rule.state])
    : JSON.stringify([rule.type, rule.effectKind]);
}

/**
 * Combines stated and inferred invariants. When both enforce the same rule the stated one is
 * kept, with the inferred evidence joined to its own; an inferred invariant with no stated twin
 * follows unchanged. Stated invariants come first.
 */
export function mergeInvariants(
  stated: readonly Invariant[],
  inferred: readonly Invariant[],
): Invariant[] {
  const twins = new Map<string, Invariant[]>();
  for (const invariant of inferred) {
    const key = ruleKey(invariant.rule);
    twins.set(key, [...(twins.get(key) ?? []), invariant]);
  }
  const merged = stated.map((invariant): Invariant => {
    const joined = (twins.get(ruleKey(invariant.rule)) ?? []).flatMap((twin) => twin.evidence);
    return { ...invariant, evidence: dedupeEvidence([...invariant.evidence, ...joined]) };
  });
  const taken = new Set(stated.map((invariant) => ruleKey(invariant.rule)));
  return [...merged, ...inferred.filter((invariant) => !taken.has(ruleKey(invariant.rule)))];
}

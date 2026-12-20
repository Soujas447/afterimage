import { isTrusted } from "../model/types.ts";
import type {
  ExecutedHistory,
  Invariant,
  InvariantRule,
  Verdict,
  Violation,
} from "../model/types.ts";

type TerminalRule = Extract<InvariantRule, { type: "terminal-state" }>;
type EffectOnceRule = Extract<InvariantRule, { type: "effect-once" }>;

function terminalViolations(
  history: ExecutedHistory,
  invariantId: string,
  rule: TerminalRule,
): Violation[] {
  return history.deliveries
    .flatMap((delivery) => delivery.transitions)
    .filter((t) => t.entityKind === rule.entityKind && t.from === rule.state)
    .map((t) => ({
      invariantId,
      deliverySeq: t.seq,
      explanation: `${t.entityKind} ${t.entityId} left terminal state ${rule.state} for ${t.to} on event ${t.eventId}`,
    }));
}

function onceViolations(
  history: ExecutedHistory,
  invariantId: string,
  rule: EffectOnceRule,
): Violation[] {
  const counts = new Map<string, number>();
  const violations: Violation[] = [];
  const effects = history.deliveries.flatMap((delivery) =>
    delivery.effects
      .filter((effect) => effect.kind === rule.effectKind)
      .map((effect) => ({ seq: delivery.seq, effect })),
  );
  for (const { seq, effect } of effects) {
    const count = (counts.get(effect.key) ?? 0) + 1;
    counts.set(effect.key, count);
    if (count > 1) {
      violations.push({
        invariantId,
        deliverySeq: seq,
        explanation: `effect ${effect.kind} with key ${effect.key} happened ${count} times, by event ${effect.eventId}`,
      });
    }
  }
  return violations;
}

function violationsOf(history: ExecutedHistory, invariant: Invariant): Violation[] {
  const { rule } = invariant;
  return rule.type === "terminal-state"
    ? terminalViolations(history, invariant.id, rule)
    : onceViolations(history, invariant.id, rule);
}

/** Every way a history breaks the given invariants. */
export function checkInvariants(
  history: ExecutedHistory,
  invariants: readonly Invariant[],
): Violation[] {
  return invariants.flatMap((invariant) => violationsOf(history, invariant));
}

/**
 * The invariants no history ever tested: a terminal-state invariant whose state no entity of
 * its kind reached, or an effect-once invariant whose effect never happened. Such a check never
 * ran, so its silence is not a pass.
 */
export function unexercised(
  invariants: readonly Invariant[],
  histories: readonly ExecutedHistory[],
): Invariant[] {
  const reached = new Set<string>();
  const happened = new Set<string>();
  for (const delivery of histories.flatMap((history) => history.deliveries)) {
    for (const t of delivery.transitions) reached.add(JSON.stringify([t.entityKind, t.to]));
    for (const effect of delivery.effects) happened.add(effect.kind);
  }
  return invariants.filter(({ rule }) =>
    rule.type === "terminal-state"
      ? !reached.has(JSON.stringify([rule.entityKind, rule.state]))
      : !happened.has(rule.effectKind),
  );
}

/**
 * Applies the verdict table of `docs/ARCHITECTURE.md`. Returns null when nothing is wrong.
 *
 * - `confirmed`: a trusted invariant is broken. The caller must also have reproduced it 3/3.
 * - `needs-review`: only an untrusted invariant is broken, or the valid orderings disagree.
 * - `suspicious`: the final state is outside the single valid outcome and no invariant is broken.
 *
 * A broken untrusted invariant takes precedence over a divergence, so the person reviewing it
 * sees the stated rule rather than a bare mismatch.
 */
export function judge(
  violations: readonly Violation[],
  invariants: readonly Invariant[],
  diverged: boolean,
  validOutcomeCount: number,
): Verdict | null {
  const broken = invariants.filter((invariant) =>
    violations.some((violation) => violation.invariantId === invariant.id),
  );
  if (broken.some(isTrusted)) return "confirmed";
  if (broken.length > 0) return "needs-review";
  if (!diverged || validOutcomeCount < 1) return null;
  return validOutcomeCount > 1 ? "needs-review" : "suspicious";
}

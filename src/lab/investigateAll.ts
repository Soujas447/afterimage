import type { ExecutedHistory, Experiment, Finding, Invariant, TargetAdapter } from "../model/types.ts";
import { consolidate } from "./consolidate.ts";
import type { LocatedFinding } from "./consolidate.ts";
import { exploreScenario } from "./findings.ts";
import type { InvestigateOptions } from "./findings.ts";
import { unexercised } from "./oracle.ts";

/** What investigating every scenario of a target found, and what it could not check. */
export interface Investigation {
  /** One finding per problem across all scenarios. */
  readonly findings: readonly Finding[];
  /** Every experiment run, across all scenarios. */
  readonly experiments: readonly Experiment[];
  /** Histories executed in a fresh world, every rerun and reference run included. */
  readonly historiesRun: number;
  /** Candidates dropped because they needed an event delivered before it was emitted. */
  readonly skippedImpossible: number;
  /** Candidates dropped because the world cannot simulate the crash they ask for. */
  readonly skippedUnsupported: number;
  /** Invariants no history ever exercised, so their silence is not a pass. */
  readonly unexercised: readonly Invariant[];
}

/** Counts the worlds a target creates: one per executed history. */
function counting(adapter: TargetAdapter, count: { histories: number }): TargetAdapter {
  return {
    ...adapter,
    createWorld: () => {
      count.histories++;
      return adapter.createWorld();
    },
  };
}

/**
 * Investigates every scenario of the target and merges the results: findings with the same
 * invariant and responsible event type become one (the smallest is kept), and a divergence whose
 * responsible event type also breaks an invariant is dropped.
 */
export async function investigateAll(
  adapter: TargetAdapter,
  options: InvestigateOptions = {},
): Promise<Investigation> {
  const count = { histories: 0 };
  const counted = counting(adapter, count);
  const located: LocatedFinding[] = [];
  const histories: ExecutedHistory[] = [];
  const experiments: Experiment[] = [];
  let skippedImpossible = 0;
  let skippedUnsupported = 0;
  for (const scenario of adapter.scenarios) {
    const result = await exploreScenario(counted, scenario, options);
    located.push(...result.located);
    histories.push(...result.histories);
    experiments.push(...result.experiments);
    skippedImpossible += result.skipped.impossible;
    skippedUnsupported += result.skipped.unsupported;
  }
  return {
    findings: consolidate(located),
    experiments,
    historiesRun: count.histories,
    skippedImpossible,
    skippedUnsupported,
    unexercised: unexercised(options.invariants ?? adapter.statedInvariants, histories),
  };
}

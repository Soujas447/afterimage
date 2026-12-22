/**
 * Runs in a child process: loads a target adapter and answers one lab request on standard output.
 * Everything that imports a target happens here, so a changed revision is always read afresh.
 */
import { pathToFileURL } from "node:url";
import {
  createContext,
  evaluate,
  executeHistory,
  investigateAll,
  listsEveryEvent,
  mergeInvariants,
  neighbourhood,
  nominalFacts,
  runExperiment,
} from "../lab/index.ts";
import type { Candidate, LabContext } from "../lab/index.ts";
import type { Invariant, Scenario, TargetAdapter } from "../model/types.ts";
import type {
  ExploreResult,
  FindingRef,
  HistoryResult,
  LabRequest,
  LabResults,
  NeighbourhoodResult,
  OutlineResult,
  ReproduceResult,
  ScenarioRun,
} from "./lab.ts";
import { candidateKey } from "./verify.ts";

async function loadAdapter(targetFile: string): Promise<TargetAdapter> {
  const loaded = (await import(pathToFileURL(targetFile).href)) as { default?: TargetAdapter };
  if (loaded.default === undefined) throw new Error(`${targetFile} has no default export`);
  return loaded.default;
}

function scenarioOf(adapter: TargetAdapter, scenarioId: string): Scenario {
  const scenario = adapter.scenarios.find((item) => item.id === scenarioId);
  if (scenario === undefined) throw new Error(`the target has no scenario ${scenarioId}`);
  return scenario;
}

async function explore(request: Extract<LabRequest, { command: "explore" }>): Promise<ExploreResult> {
  const adapter = await loadAdapter(request.targetFile);
  const invariants = mergeInvariants(adapter.statedInvariants, request.inferred);
  const report = await investigateAll(adapter, { invariants, budget: request.budget });
  return {
    findings: report.findings,
    invariants,
    experiments: report.experiments.map((experiment) => ({
      id: experiment.id,
      scenarioId: experiment.scenarioId,
      key: candidateKey({ perturbations: experiment.perturbations }),
      invariantIds: experiment.violations.map((violation) => violation.invariantId),
      diverged: experiment.diverged,
    })),
    historiesRun: report.historiesRun,
    skippedImpossible: report.skippedImpossible,
    skippedUnsupported: report.skippedUnsupported,
    unexercised: report.unexercised.map((invariant) => invariant.id),
  };
}

/**
 * The finding's perturbations, then the same with the order its history first delivered events in.
 * That order leaves out an event a perturbation delayed, and then it is no delivery order at all.
 */
function candidatesFor(finding: FindingRef, scenario: Scenario): Candidate[] {
  const plain: Candidate = { perturbations: finding.perturbations };
  const ordered: Candidate = { perturbations: finding.perturbations, order: finding.deliveryOrder };
  return listsEveryEvent(scenario, finding.deliveryOrder) ? [plain, ordered] : [plain];
}

function matches(finding: FindingRef, violated: readonly string[], diverged: boolean): boolean {
  return finding.invariantId === null ? diverged : violated.includes(finding.invariantId);
}

async function reproduce(request: Extract<LabRequest, { command: "reproduce" }>): Promise<ReproduceResult> {
  const { finding } = request;
  const adapter = await loadAdapter(request.targetFile);
  const context = await createContext(adapter, scenarioOf(adapter, finding.scenarioId), {
    invariants: request.invariants,
  });
  let last: ReproduceResult = { reproduced: false, candidate: null, matched: 0, attempted: 0, violated: [], diverged: false };
  for (const candidate of candidatesFor(finding, context.scenario)) {
    const { experiment } = await runExperiment(context, candidate);
    const violated = experiment.violations.map((violation) => violation.invariantId);
    const { matched, attempted } = experiment.reproductions;
    const same = experiment.outcomeHash === finding.outcomeHash && matches(finding, violated, experiment.diverged);
    last = { reproduced: same && matched === attempted, candidate, matched, attempted, violated, diverged: experiment.diverged };
    if (same) return last;
  }
  return { ...last, reproduced: false, candidate: null };
}

async function resultOf(context: LabContext, candidate: Candidate): Promise<HistoryResult | null> {
  try {
    const evaluation = await evaluate(context, candidate);
    return {
      key: candidateKey(candidate),
      violated: evaluation.violations.map((violation) => violation.invariantId),
      diverged: evaluation.diverged,
      outcome: evaluation.outcomeHash,
    };
  } catch {
    return null;
  }
}

async function runScenario(
  adapter: TargetAdapter,
  scenario: Scenario,
  invariants: readonly Invariant[],
  request: Extract<LabRequest, { command: "neighbourhood" }>,
): Promise<ScenarioRun> {
  const context = await createContext(adapter, scenario, { invariants });
  const extra = request.extra.filter((item) => item.scenarioId === scenario.id).map((item) => item.candidate);
  const candidates = new Map<string, Candidate>();
  const facts = nominalFacts(context.nominal);
  for (const candidate of [...neighbourhood(scenario, request.budget, facts), ...extra]) {
    candidates.set(candidateKey(candidate), candidate);
  }
  const nominal = await evaluate(context, { perturbations: [] });
  const results: HistoryResult[] = [];
  for (const candidate of candidates.values()) {
    const result = await resultOf(context, candidate);
    if (result !== null) results.push(result);
  }
  return { scenarioId: scenario.id, nominal: nominal.outcomeHash, results };
}

async function runNeighbourhood(
  request: Extract<LabRequest, { command: "neighbourhood" }>,
): Promise<NeighbourhoodResult> {
  const adapter = await loadAdapter(request.targetFile);
  const scenarios: ScenarioRun[] = [];
  for (const scenario of adapter.scenarios) {
    scenarios.push(await runScenario(adapter, scenario, request.invariants, request));
  }
  return { scenarios };
}

async function outline(request: Extract<LabRequest, { command: "outline" }>): Promise<OutlineResult> {
  const adapter = await loadAdapter(request.targetFile);
  const scenarios: OutlineResult["scenarios"][number][] = [];
  for (const scenario of adapter.scenarios) {
    const { effectCounts } = nominalFacts(await executeHistory(adapter, scenario, []));
    const events = scenario.events.map(({ id, type }) => ({ id, type, effects: effectCounts[id] ?? 0 }));
    scenarios.push({ id: scenario.id, events });
  }
  return { scenarios };
}

async function handle(request: LabRequest): Promise<LabResults[LabRequest["command"]]> {
  switch (request.command) {
    case "outline":
      return outline(request);
    case "explore":
      return explore(request);
    case "reproduce":
      return reproduce(request);
    case "neighbourhood":
      return runNeighbourhood(request);
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const request = JSON.parse(await readStdin()) as LabRequest;
process.stdout.write(`${JSON.stringify({ result: await handle(request) })}\n`);

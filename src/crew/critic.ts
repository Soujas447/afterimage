import { runLab } from "./lab.ts";
import type { ScenarioOutline } from "./lab.ts";
import type { Finding, Invariant, Perturbation } from "../model/types.ts";
import { asList, asRecord, asText } from "./json.ts";
import type { Repairer, RepairResult } from "./tirion.ts";
import { judgeChallenges } from "./verify.ts";
import type { Challenge, ChallengeOutcome } from "./verify.ts";

/** The most histories one critic may propose, and the most perturbations in each. */
export const MAX_CHALLENGES = 12;
export const MAX_PERTURBATIONS = 4;
/** How many the brief asks for even when the critic finds nothing wrong. Fewer is still accepted. */
const MIN_ASKED = 6;
const MAX_DIFF_CHARS = 12_000;

export interface CriticBriefInput {
  readonly finding: Finding;
  readonly invariants: readonly Invariant[];
  readonly scenarios: readonly ScenarioOutline[];
  /** The repair under review, as a unified diff. */
  readonly diff: string;
  readonly targetDir: string;
}

function scenarioLines(scenario: ScenarioOutline): string {
  const events = scenario.events.map((event) => `  - \`${event.id}\` (${event.type}, ${event.effects} outside effects)`);
  return [`- scenario \`${scenario.id}\`, events in their normal order:`, ...events].join("\n");
}

/** The task for the critic: break this repair with event histories nobody has tried. */
export function buildCriticBrief(input: CriticBriefInput): string {
  const { finding, invariants, scenarios, targetDir } = input;
  const diff = input.diff.length > MAX_DIFF_CHARS ? `${input.diff.slice(0, MAX_DIFF_CHARS)}\n... (cut)` : input.diff;
  return [
    "# Review task: break this repair",
    "",
    `Another agent repaired a defect in the system under \`${targetDir}\`. The repair is already in this worktree. Your job is to find an event history in which the repair is still wrong, or in which it breaks something that worked.`,
    "",
    "## The defect",
    finding.title,
    "",
    "## The rules the system must keep",
    ...invariants.map((invariant) => `- ${invariant.statement} (\`${invariant.id}\`)`),
    "",
    "## The repair",
    "```diff",
    diff.trim(),
    "```",
    "",
    "## The events you can use",
    ...scenarios.map(scenarioLines),
    "",
    "## How to answer",
    "Read the repaired handlers and think about what the repair assumes: which event it expects first, what it remembers and when it saves it, what happens if it stops halfway. Do not change any file and do not run anything: edits are thrown away.",
    `Most single perturbations have already been tried, and some pairs. Combinations of two to ${MAX_PERTURBATIONS} are the most useful.`,
    "End your answer with one JSON array and nothing after it, holding at most " + `${MAX_CHALLENGES} histories. Each is an object:`,
    "```json",
    '[{"scenarioId": "...", "reason": "one sentence: what should go wrong", "perturbations": [',
    '  {"type": "delay", "eventId": "...", "afterEventId": "..."},',
    '  {"type": "duplicate", "eventId": "...", "afterEventId": "..."},',
    '  {"type": "reorder", "eventId": "...", "beforeEventId": "..."},',
    '  {"type": "crash-before-ack", "eventId": "..."},',
    '  {"type": "crash-after-effect", "eventId": "...", "effectIndex": 1}',
    "]}]",
    "```",
    "- `delay`: the event is delivered only after `afterEventId`. `reorder`: it is delivered before `beforeEventId`. `duplicate`: it is delivered a second time, after `afterEventId`.",
    "- `crash-after-effect`: the handler is stopped right after its outside effect number `effectIndex`, before the lines that follow, saves included. The event is then delivered again.",
    "- `crash-before-ack`: the handler finishes and saves, but the event is delivered again.",
    `Use only the scenario and event ids listed above. A lab runs every history you propose, and only what it confirms counts. A proposal is a test, not a claim that the repair is wrong, and one that holds costs nothing. So always propose at least ${MIN_ASKED}, those that come closest to breaking the repair, and say in \`reason\` which assumption each one tests.`,
    "",
  ].join("\n");
}

type Known = (id: unknown) => id is string;

function toPerturbation(value: unknown, known: Known): Perturbation | null {
  const { type, eventId, afterEventId, beforeEventId, effectIndex } = asRecord(value);
  if (!known(eventId)) return null;
  switch (type) {
    case "delay":
    case "duplicate":
      return known(afterEventId) ? { type, eventId, afterEventId } : null;
    case "reorder":
      return known(beforeEventId) ? { type, eventId, beforeEventId } : null;
    case "crash-before-ack":
      return { type, eventId };
    case "crash-after-effect":
      return typeof effectIndex === "number" && Number.isInteger(effectIndex) && effectIndex > 0 ? { type, eventId, effectIndex } : null;
    default:
      return null;
  }
}

function toChallenge(value: unknown, scenarios: readonly ScenarioOutline[]): Challenge | null {
  const { scenarioId, reason, perturbations } = asRecord(value);
  const scenario = scenarios.find((item) => item.id === scenarioId);
  if (scenario === undefined) return null;
  const ids = new Set(scenario.events.map((event) => event.id));
  const known: Known = (id): id is string => typeof id === "string" && ids.has(id);
  const proposed = asList(perturbations);
  const parsed = proposed.map((item) => toPerturbation(item, known)).filter((item) => item !== null);
  if (parsed.length === 0 || parsed.length !== proposed.length || parsed.length > MAX_PERTURBATIONS) return null;
  return { scenarioId: scenario.id, reason: asText(reason).slice(0, 300), candidate: { perturbations: parsed } };
}

/** The last JSON array in the text: every `[` is a possible start, the outermost that parses wins. */
function lastArray(text: string): unknown[] | null {
  const end = text.lastIndexOf("]");
  for (let start = text.indexOf("["); start >= 0 && start < end; start = text.indexOf("[", start + 1)) {
    try {
      const value: unknown = JSON.parse(text.slice(start, end + 1));
      if (Array.isArray(value)) return value;
    } catch {
      continue;
    }
  }
  return null;
}

export interface ParsedChallenges {
  readonly challenges: readonly Challenge[];
  /** Proposals that name unknown events, or are not histories at all. */
  readonly rejected: number;
}

/** Reads the critic's answer. Nothing in it is trusted: only histories made of known events come through. */
export function parseChallenges(text: string, scenarios: readonly ScenarioOutline[]): ParsedChallenges | null {
  const proposed = lastArray(text);
  if (proposed === null) return null;
  const challenges = proposed.map((item) => toChallenge(item, scenarios)).filter((item) => item !== null).slice(0, MAX_CHALLENGES);
  return { challenges, rejected: proposed.length - challenges.length };
}

export interface ReviewRequest {
  readonly critic: Repairer;
  readonly finding: Finding;
  readonly invariants: readonly Invariant[];
  readonly diff: string;
  readonly targetDir: string;
  readonly worktree: string;
  readonly timeoutSeconds: number;
  readonly baselineFile: string;
  readonly patchedFile: string;
  /** Called when the critic has stopped, before the lab runs: throws away whatever it edited. */
  readonly discardEdits: () => Promise<void>;
}

/**
 * What one review came to. `unavailable` means nothing was tested. A critic never approves a repair:
 * `passed` only says that the histories it proposed held.
 */
export interface CriticReview {
  readonly status: "passed" | "failed" | "unavailable";
  readonly summary: string;
  readonly answer: RepairResult;
  readonly outcomes: readonly ChallengeOutcome[];
  readonly rejected: number;
}

function describeObjection(outcome: ChallengeOutcome): string {
  return [
    `- scenario ${outcome.scenarioId}: ${JSON.stringify(outcome.perturbations)}`,
    `  the critic said: ${outcome.reason}`,
    ...outcome.problems.map((problem) => `  the lab found: ${problem}`),
  ].join("\n");
}

function verdictOf(outcomes: readonly ChallengeOutcome[]): Pick<CriticReview, "status" | "summary"> {
  const ran = outcomes.filter((outcome) => outcome.ran);
  const upheld = ran.filter((outcome) => outcome.problems.length > 0);
  if (upheld.length > 0) {
    const head = `the lab confirmed ${upheld.length} of the critic's ${ran.length} histories against the repair`;
    return { status: "failed", summary: [head, ...upheld.map(describeObjection), "Fix the cause, not these histories."].join("\n") };
  }
  if (ran.length === 0) return { status: "unavailable", summary: "the critic proposed no history the lab could run" };
  return { status: "passed", summary: `${ran.length} histories proposed by the critic held` };
}

/** Asks the critic for histories that should break the repair, then lets the lab decide. */
export async function reviewRepair(request: ReviewRequest): Promise<CriticReview> {
  const { baselineFile, patchedFile, invariants, finding } = request;
  const { scenarios } = await runLab<"outline">({ command: "outline", targetFile: patchedFile });
  const task = buildCriticBrief({ finding, invariants, scenarios, diff: request.diff, targetDir: request.targetDir });
  const answer = await request.critic.repair({ task, worktree: request.worktree, timeoutSeconds: request.timeoutSeconds });
  await request.discardEdits();
  const nothing = { answer, outcomes: [], rejected: 0, status: "unavailable" } as const;
  if (answer.status !== "completed") return { ...nothing, summary: `the critic did not finish: ${answer.outcome}` };
  const parsed = parseChallenges(answer.finalText, scenarios);
  if (parsed === null) return { ...nothing, summary: "the critic's answer held no list of histories" };
  if (parsed.challenges.length === 0) return { ...nothing, ...verdictOf([]), rejected: parsed.rejected };
  const shared = { command: "neighbourhood", invariants, budget: 0, extra: parsed.challenges } as const;
  const [baseline, patched] = await Promise.all([
    runLab<"neighbourhood">({ ...shared, targetFile: baselineFile }),
    runLab<"neighbourhood">({ ...shared, targetFile: patchedFile }),
  ]);
  const outcomes = judgeChallenges(baseline, patched, parsed.challenges, finding.invariantId);
  return { ...verdictOf(outcomes), answer, outcomes, rejected: parsed.rejected };
}

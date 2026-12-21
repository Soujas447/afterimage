import type { Delivery, Finding, Invariant, SourceRef } from "../model/types.ts";

export interface BriefInput {
  readonly finding: Finding;
  readonly invariant: Invariant | null;
  /** Source locations worth reading first: the invariant's evidence and the handlers involved. */
  readonly sourceRefs: readonly SourceRef[];
  /** The target's directory, repo-relative with forward slashes. */
  readonly targetDir: string;
}

/** Arguments for `node` that run the target's tests from the worktree root. */
export function testArguments(targetDir: string): string[] {
  return ["--test", `${targetDir}/**/*.test.ts`];
}

function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function changes(delivery: Delivery): string {
  const moves = delivery.transitions.map(
    (move) => `${move.entityKind} ${move.entityId}: ${move.from ?? "(new)"} -> ${move.to}`,
  );
  const effects = delivery.effects.map((effect) => `${effect.kind}(${effect.key})`);
  return [...moves, ...effects].join("; ") || "none";
}

function deliveryRow(delivery: Delivery): string {
  const result = delivery.acknowledged ? "acknowledged" : `not acknowledged (${delivery.error ?? "error"})`;
  const cells = [
    String(delivery.seq),
    delivery.event.type,
    delivery.event.id,
    `${delivery.cause} #${delivery.attempt}`,
    result,
    changes(delivery),
  ];
  return `| ${cells.map(cell).join(" | ")} |`;
}

/** The minimal history as a markdown table, one row per delivery. */
export function deliveryTable(deliveries: readonly Delivery[]): string {
  const head = "| # | event | event id | delivery | result | changes |\n|---|---|---|---|---|---|";
  return [head, ...deliveries.map(deliveryRow)].join("\n");
}

function refBlock(ref: SourceRef): string {
  return `- \`${ref.file}:${ref.line}-${ref.endLine}\`\n\n\`\`\`ts\n${ref.excerpt}\n\`\`\``;
}

function uniqueRefs(refs: readonly SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = `${ref.file}:${ref.line}:${ref.endLine}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The task for the repairer. It carries the one minimal history, the code to read first and the
 * rules. It says that other histories will judge the change, and it shows none of them.
 */
export function buildBrief(input: BriefInput): string {
  const { finding, invariant, sourceRefs, targetDir } = input;
  const violations = finding.minimal.violations.map((violation) => `- ${violation.explanation}`);
  const testLine = `node ${testArguments(targetDir).map((part) => `"${part}"`).join(" ")}`;
  return [
    "# Repair task",
    "",
    `A deterministic lab found a defect in the system under \`${targetDir}\`.`,
    "",
    "## The invariant",
    invariant === null
      ? "No stated invariant is broken: the final state matches no valid ordering of the events."
      : `${invariant.statement} (\`${invariant.id}\`)`,
    "",
    `## The smallest history that shows it (scenario \`${finding.minimal.scenarioId}\`)`,
    finding.minimal.hypothesis,
    "",
    deliveryTable(finding.history.deliveries),
    "",
    violations.length > 0 ? `What broke:\n${violations.join("\n")}` : `What happened: ${finding.title}`,
    "",
    "## Where to look first",
    uniqueRefs(sourceRefs).map(refBlock).join("\n\n") || "No source reference was found; search the handlers named in the table.",
    "",
    "## Constraints",
    "- Make the smallest change that removes the cause. Do not paper over this one history.",
    "- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.",
    "- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.",
    "- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.",
    "- Do not edit existing tests.",
    "- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.",
    "",
    "## Checking your change",
    `From the worktree root, run the tests with \`${testLine}\` and the type check with \`node node_modules/typescript/bin/tsc --noEmit\`.`,
    "These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.",
    "",
  ].join("\n");
}

const MAX_EVIDENCE_CHARS = 6000;

/** The brief again, with what the previous attempt got wrong appended. Long output keeps its tail. */
export function buildRetryBrief(brief: string, stage: string, evidence: string): string {
  const shown = evidence.length > MAX_EVIDENCE_CHARS ? `...${evidence.slice(-MAX_EVIDENCE_CHARS)}` : evidence;
  return [
    brief,
    `## The previous attempt failed at: ${stage}`,
    "The worktree holds that attempt's changes. Fix what failed with a further small change.",
    "",
    "```text",
    shown.trim(),
    "```",
    "",
  ].join("\n");
}

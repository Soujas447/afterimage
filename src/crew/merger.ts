import { protectedChanges } from "./status.ts";
import type { Repairer, RepairResult } from "./tirion.ts";
import { changeOf, changedFiles, commit, resetWorktree, restoreFromBase } from "./worktree.ts";
import type { Worktree } from "./worktree.ts";

/** Longest change put in front of the merger; a repair is a few dozen lines, so this is a guard, not a limit. */
const MAX_PATCH_CHARS = 16_000;

export interface MergeBriefInput {
  /** The target's directory, repo-relative. */
  readonly targetDir: string;
  /** Titles of the verified repairs the branch already holds. */
  readonly holds: readonly string[];
  /** Title of the finding whose repair git could not merge. */
  readonly title: string;
  readonly conflicts: readonly string[];
  /** That repair's change against the base revision. */
  readonly patch: string;
}

/** The task for Tirion when two verified repairs change the same lines. */
export function buildMergeBrief(input: MergeBriefInput): string {
  const patch = input.patch.length > MAX_PATCH_CHARS ? `${input.patch.slice(0, MAX_PATCH_CHARS)}\n... (cut)` : input.patch;
  return [
    "# Merge task: two verified repairs change the same lines",
    "",
    `This worktree is a branch of the system under \`${input.targetDir}\`. It already holds these repairs, each verified on its own:`,
    ...input.holds.map((title) => `- ${title}`),
    "",
    `Another verified repair, for "${input.title}", changes the same lines, so git could not merge it. Its conflicts are in ${input.conflicts.map((file) => `\`${file}\``).join(", ")}. Its change against the base revision is below.`,
    "",
    "```diff",
    patch.trim(),
    "```",
    "",
    "## What to do",
    `Read \`${input.targetDir}/README.md\` first if there is one. Then make this branch do what that change does as well, without undoing anything the branch already does: both repairs must hold together. Bring its regression test over too, as its own test file or beside the existing ones.`,
    "Do not edit any file whose name starts with `afterimage.`; those files belong to the harness, and changes to them are thrown away.",
    "Run the target's tests before you finish. Every test must pass, the ones already on this branch included.",
    "Independent checks follow: the tests, a secret scan, SonarQube's quality gate and a replay of each repair's held-out histories. Nothing you say about the result is taken on trust.",
  ].join("\n");
}

export interface ReapplyRequest {
  readonly merger: Repairer;
  readonly worktree: Worktree;
  /** The repair's own commit. */
  readonly revision: string;
  readonly brief: Omit<MergeBriefInput, "patch">;
  readonly message: string;
  readonly timeoutSeconds: number;
}

export interface Reapplied {
  readonly result: RepairResult;
  /** The commit the merger's edits became, or null when nothing usable was left. */
  readonly commit: string | null;
  /** Files the brief forbids, put back before the commit. */
  readonly restored: readonly string[];
}

/**
 * Hands a repair that git could not merge to the merger and commits what it changed. A merger that
 * stopped early may still have left a good change; the checks that follow judge it either way.
 */
export async function reapply(request: ReapplyRequest): Promise<Reapplied> {
  const { merger, worktree } = request;
  const task = buildMergeBrief({ ...request.brief, patch: await changeOf(worktree, request.revision) });
  const result = await merger.repair({ task, worktree: worktree.path, timeoutSeconds: request.timeoutSeconds });
  if (result.status === "deferred") {
    await resetWorktree(worktree);
    return { result, commit: null, restored: [] };
  }
  const restored = protectedChanges(await changedFiles(worktree)).map((change) => change.file);
  await restoreFromBase(worktree, restored);
  const made = await commit(worktree, request.message);
  if (made === null) await resetWorktree(worktree);
  return { result, commit: made, restored };
}

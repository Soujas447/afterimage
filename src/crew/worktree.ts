import { execFile } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { executable } from "./executable.ts";
import { safeIdentifier } from "./paths.ts";

const IDENTITY = ["-c", "user.name=afterimage", "-c", "user.email=afterimage@localhost"];
const LINK_RULE = "/node_modules";

/** Runs git with an argument array, never through a shell. Rejects with git's own message. */
export function git(cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(executable("git"), [...args], { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error(`git ${args.join(" ")} failed: ${stderr.trim() || error.message}`));
    });
  });
}

export async function repoRoot(dir: string): Promise<string> {
  return path.normalize((await git(dir, ["rev-parse", "--show-toplevel"])).trim());
}

export async function headRevision(dir: string): Promise<string> {
  return (await git(dir, ["rev-parse", "HEAD"])).trim();
}

/** One investigation's checkout and the branch it lives on. */
export interface Worktree {
  readonly path: string;
  readonly branch: string;
  readonly base: string;
}

export interface WorktreeRequest {
  readonly repoRoot: string;
  /** Where worktrees live, outside the files of the main checkout (`.afterimage/worktrees`). */
  readonly worktreesDir: string;
  readonly investigationId: string;
  readonly base: string;
  /**
   * The run the worktree belongs to. Finding ids repeat from run to run, so without it a new run
   * would reuse an old run's worktree and push over the branch behind an earlier pull request.
   */
  readonly runId?: string;
}

/** The branch and folder of one investigation: `afterimage/<run>/<finding>`, or `afterimage/<finding>` without a run. */
export function worktreePlace(request: WorktreeRequest): { readonly branch: string; readonly dir: string } {
  const id = safeIdentifier(request.investigationId);
  if (request.runId === undefined) return { branch: `afterimage/${id}`, dir: path.join(request.worktreesDir, id) };
  const run = safeIdentifier(request.runId.toLowerCase());
  return { branch: `afterimage/${run}/${id}`, dir: path.join(request.worktreesDir, run, id) };
}

function isLink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

function linkNodeModules(root: string, worktree: string): void {
  const source = path.join(root, "node_modules");
  const link = path.join(worktree, "node_modules");
  if (existsSync(source) && !isLink(link) && !existsSync(link)) symlinkSync(source, link, "junction");
}

/** Removes only the link, never what it points at. */
function unlinkNodeModules(worktree: string): void {
  const link = path.join(worktree, "node_modules");
  if (!isLink(link)) return;
  try {
    unlinkSync(link);
  } catch {
    rmdirSync(link);
  }
}

async function branchExists(root: string, branch: string): Promise<boolean> {
  try {
    await git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

/** Creates the investigation's worktree and branch (see `worktreePlace`), or reuses them when they exist. */
export async function ensureWorktree(request: WorktreeRequest): Promise<Worktree> {
  const { branch, dir } = worktreePlace(request);
  const worktree: Worktree = { path: dir, branch, base: request.base };
  if (!existsSync(path.join(dir, ".git"))) {
    mkdirSync(path.dirname(dir), { recursive: true });
    await git(request.repoRoot, ["worktree", "prune"]);
    const args = (await branchExists(request.repoRoot, branch))
      ? ["worktree", "add", dir, branch]
      : ["worktree", "add", "-b", branch, dir, request.base];
    await git(request.repoRoot, args);
  }
  linkNodeModules(request.repoRoot, dir);
  return worktree;
}

/** Throws away uncommitted edits, keeping the commits already made. */
export async function resetWorktree(worktree: Worktree, revision = "HEAD"): Promise<void> {
  await git(worktree.path, ["reset", "--hard", revision]);
  await git(worktree.path, ["clean", "-fd", "-e", "node_modules"]);
}

/** Puts the branch back on the base revision. */
export async function resetToBase(worktree: Worktree): Promise<void> {
  await git(worktree.path, ["reset", "--hard", worktree.base]);
  await git(worktree.path, ["clean", "-fd", "-e", "node_modules"]);
}

/** Puts these files back as they were at the base revision. */
export async function restoreFromBase(worktree: Worktree, files: readonly string[]): Promise<void> {
  if (files.length > 0) await git(worktree.path, ["checkout", worktree.base, "--", ...files]);
}

/**
 * Lists the node_modules link in the repository's local exclude file, so `git add -A` skips it
 * whether or not the target's .gitignore mentions it. Naming it in a pathspec instead makes git
 * refuse the whole add when a .gitignore already ignores it.
 */
async function excludeNodeModulesLink(worktree: Worktree): Promise<void> {
  const file = path.resolve(worktree.path, (await git(worktree.path, ["rev-parse", "--git-path", "info/exclude"])).trim());
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (current.split(/\r?\n/).includes(LINK_RULE)) return;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${current === "" || current.endsWith("\n") ? "" : "\n"}${LINK_RULE}\n`);
}

async function stageAll(worktree: Worktree): Promise<void> {
  await excludeNodeModulesLink(worktree);
  await git(worktree.path, ["add", "-A"]);
}

/** Commits every change except the node_modules link. Returns the new commit, or null when nothing changed. */
export async function commit(worktree: Worktree, message: string): Promise<string | null> {
  await stageAll(worktree);
  const staged = (await git(worktree.path, ["diff", "--cached", "--name-only"])).trim();
  if (staged === "") return null;
  await git(worktree.path, [...IDENTITY, "commit", "--no-verify", "-m", message]);
  return headRevision(worktree.path);
}

const NEW_TEST = /\.test\.ts$/;

/** True when both sides added the file, so neither version changes something that was there before. */
async function addedByBoth(worktree: Worktree, file: string): Promise<boolean> {
  return (await git(worktree.path, ["status", "--porcelain", "--", file])).startsWith("AA ");
}

/** Keeps the branch's own version of a test file and saves the incoming one, unchanged, beside it. */
async function keepBothTests(worktree: Worktree, revision: string, file: string, label: string): Promise<void> {
  const beside = file.replace(NEW_TEST, `.${safeIdentifier(label)}.test.ts`);
  const incoming = await git(worktree.path, ["show", `${revision}:${file}`]);
  await git(worktree.path, ["checkout", "--ours", "--", file]);
  writeFileSync(path.join(worktree.path, beside), incoming, { flag: "wx" });
  await git(worktree.path, ["add", "--", file, beside]);
}

export interface MergeRequest {
  readonly revision: string;
  readonly message: string;
  /** Goes into the name of a test file that has to be kept beside another of the same name. */
  readonly label: string;
}

/**
 * Merges a commit into the worktree's branch. Returns the files in conflict, none when it merged.
 * Two repairs often name their new test file alike; both files are kept. Any other conflict is not
 * guessed at: the merge is undone. A merge that fails for another reason rejects.
 */
export async function mergeCommit(worktree: Worktree, request: MergeRequest): Promise<string[]> {
  const { revision, message, label } = request;
  try {
    await git(worktree.path, [...IDENTITY, "merge", "--no-ff", "--no-verify", "-m", message, revision]);
    return [];
  } catch (error) {
    const conflicts = (await git(worktree.path, ["diff", "--name-only", "--diff-filter=U"])).split("\n").filter((file) => file !== "");
    if (conflicts.length === 0) throw error;
    const bothNew = await Promise.all(conflicts.map((file) => addedByBoth(worktree, file)));
    if (conflicts.every((file, index) => NEW_TEST.test(file) && bothNew[index] === true)) {
      for (const file of conflicts) await keepBothTests(worktree, revision, file, label);
      await git(worktree.path, [...IDENTITY, "commit", "--no-verify", "-m", message]);
      return [];
    }
    await git(worktree.path, ["merge", "--abort"]);
    return conflicts;
  }
}

export interface ChangedFile {
  readonly status: "A" | "M" | "D";
  readonly file: string;
}

function parseNameStatus(text: string): ChangedFile[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line): ChangedFile => {
      const [code = "M", ...rest] = line.split("\t");
      const status = code.startsWith("A") ? "A" : code.startsWith("D") ? "D" : "M";
      return { status, file: rest.join("\t") };
    });
}

/** Every file the worktree changes relative to its base, committed or not. */
export async function changedFiles(worktree: Worktree): Promise<ChangedFile[]> {
  await stageAll(worktree);
  const text = await git(worktree.path, ["diff", "--cached", "--name-status", "--no-renames", worktree.base]);
  return parseNameStatus(text);
}

/** The patch from the base revision to the worktree's current state. */
export async function diff(worktree: Worktree): Promise<string> {
  await stageAll(worktree);
  return git(worktree.path, ["diff", "--cached", "--no-renames", worktree.base]);
}

/** What a commit changes relative to the worktree's base revision. */
export function changeOf(worktree: Worktree, revision: string): Promise<string> {
  return git(worktree.path, ["diff", "--no-renames", worktree.base, revision]);
}

/** Unlinks node_modules first, so removing the worktree can never reach the real dependencies. */
export async function removeWorktree(root: string, worktree: Worktree): Promise<void> {
  unlinkNodeModules(worktree.path);
  await git(root, ["worktree", "remove", "--force", worktree.path]);
}

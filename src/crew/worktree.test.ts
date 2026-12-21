import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { changedFiles, commit, ensureWorktree, git, headRevision, removeWorktree, worktreePlace } from "./worktree.ts";
import type { Worktree } from "./worktree.ts";

async function repository(ignoreNodeModules: boolean): Promise<string> {
  const root = mkdtempSync(path.join(os.tmpdir(), "afterimage-worktree-"));
  await git(root, ["init", "-q"]);
  writeFileSync(path.join(root, "a.ts"), "export const a = 1;\n");
  if (ignoreNodeModules) writeFileSync(path.join(root, ".gitignore"), "node_modules/\n");
  mkdirSync(path.join(root, "node_modules", "dep"), { recursive: true });
  writeFileSync(path.join(root, "node_modules", "dep", "index.js"), "module.exports = 1;\n");
  await git(root, ["add", "a.ts", ...(ignoreNodeModules ? [".gitignore"] : [])]);
  await git(root, ["-c", "user.name=t", "-c", "user.email=t@localhost", "commit", "-q", "-m", "base"]);
  return root;
}

for (const ignored of [true, false]) {
  test(`a repair commits its edits and never the node_modules link (node_modules ${ignored ? "" : "not "}ignored)`, async () => {
    const root = await repository(ignored);
    let worktree: Worktree | null = null;
    try {
      const base = await headRevision(root);
      worktree = await ensureWorktree({ repoRoot: root, worktreesDir: path.join(root, ".afterimage", "worktrees"), investigationId: "finding-0123456789ab", base });
      writeFileSync(path.join(worktree.path, "a.ts"), "export const a = 2;\n");
      writeFileSync(path.join(worktree.path, "a.test.ts"), "// regression test\n");
      const head = await commit(worktree, "repair");
      assert.notEqual(head, null);
      const files = (await git(worktree.path, ["show", "--name-only", "--format=", "HEAD"])).trim().split("\n").sort();
      assert.deepEqual(files, ["a.test.ts", "a.ts"]);
      assert.deepEqual((await changedFiles(worktree)).map((change) => change.file).sort(), ["a.test.ts", "a.ts"]);
    } finally {
      if (worktree !== null) await removeWorktree(root, worktree);
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("each run gets its own branch and folder, so a later run never pushes over an earlier pull request", () => {
  const request = { repoRoot: "/r", worktreesDir: path.join("/r", "w"), investigationId: "finding-28ebf0bd89ad", base: "b" };
  const first = worktreePlace({ ...request, runId: "2026-12-21T02-41-09-947Z" });
  const second = worktreePlace({ ...request, runId: "2026-12-22T10-00-00-000Z" });
  assert.equal(first.branch, "afterimage/2026-12-21t02-41-09-947z/finding-28ebf0bd89ad");
  assert.notEqual(first.branch, second.branch);
  assert.notEqual(first.dir, second.dir);
  assert.equal(worktreePlace(request).branch, "afterimage/finding-28ebf0bd89ad");
  assert.throws(() => worktreePlace({ ...request, runId: "../../etc" }));
});

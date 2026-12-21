import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "cli.ts");

function runCli(args: readonly string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { windowsHide: true }, (error, _stdout, stderr) => {
      resolve({ code: error === null ? 0 : Number(error.code ?? 1), stderr });
    });
  });
}

test("a run folder outside runs/ is refused before anything is written", async () => {
  const result = await runCli(["verify-ledger", "--run", path.join("..", "..", "elsewhere")]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /is outside/);
});

test("a target outside the project is refused", async () => {
  const result = await runCli(["investigate", "--once", "--target", path.join("..", "..")]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /is outside/);
});

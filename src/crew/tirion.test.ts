import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { TirionRepairer, childEnvironment, tirionArguments } from "./tirion.ts";

/** A stand-in for the tirion executable: reads stdin, prints a result, exits as told by its first argument. */
function fakeTirion(dir: string, result: string, exitCode: number): string {
  const script = path.join(dir, "fake-tirion.mjs");
  const body = `let s=''; process.stdin.on('data',d=>s+=d); process.stdin.on('end',()=>{ console.log(${JSON.stringify(result)}); console.log('stdin:'+s.length); process.exit(${exitCode}); });`;
  writeFileSync(script, body);
  return script;
}

async function repairWith(result: string, exitCode: number) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tirion-"));
  const repairer = new TirionRepairer({ command: process.execPath, leadingArgs: [fakeTirion(dir, result, exitCode)] });
  return repairer.repair({ task: "fix it", worktree: dir, timeoutSeconds: 30 });
}

test("a completed result is parsed", async () => {
  const json = JSON.stringify({ session_id: "sess_1", outcome: { status: "completed" }, exit_classification: "success", final_text: "done", usage: { turn: { input_tokens: 5, output_tokens: 2, subscription_covered_usd_micros: 900 } } });
  const result = await repairWith(json, 0);
  assert.equal(result.status, "completed");
  assert.equal(result.sessionId, "sess_1");
  assert.equal(result.finalText, "done");
  assert.deepEqual(result.usage, { inputTokens: 5, outputTokens: 2, estimatedUsdMicros: null, subscriptionCoveredUsdMicros: 900 });
});

test("a usage limit is deferred, not a failed repair", async () => {
  const json = JSON.stringify({ session_id: "sess_2", outcome: { status: "incomplete", reason: "usage_limit" }, exit_classification: "usage_limit" });
  assert.equal((await repairWith(json, 1)).status, "deferred");
});

test("exit 75, a lost connection, is deferred even without a result", async () => {
  assert.equal((await repairWith("connection dropped", 75)).status, "deferred");
});

test("an ordinary failure is failed", async () => {
  const json = JSON.stringify({ session_id: "sess_3", outcome: { status: "incomplete", reason: "unknown_stop" }, exit_classification: "incomplete" });
  assert.equal((await repairWith(json, 1)).status, "failed");
});

test("the child gets only the allowed variables", () => {
  const env = childEnvironment({ PATH: "/bin", HOME: "/h", SONAR_TOKEN: "secret", Temp: "/t", OTHER: "x" }, "/extra");
  assert.deepEqual(Object.keys(env).sort(), ["DO_NOT_TRACK", "HOME", "PATH", "TEMP"]);
  assert.ok(env["PATH"]?.startsWith("/extra"));
  assert.ok(tirionArguments(60).join(" ").startsWith("--prompt - --access workspace --prompt-permission-mode fail-on-ask --format result-json --timeout 60"));
});

test("a provider profile is passed to Tirion only when one is named", () => {
  assert.ok(!tirionArguments(60).includes("--build-provider-profile"));
  assert.deepEqual(tirionArguments(60, "chatgpt").slice(0, 2), ["--build-provider-profile", "chatgpt"]);
});

test("a retry resumes the earlier session and keeps every guard", () => {
  const args = tirionArguments(60, "chatgpt", "sess_9");
  assert.deepEqual(args.slice(0, 4), ["--build-provider-profile", "chatgpt", "--resume", "sess_9"]);
  assert.ok(args.join(" ").includes("--access workspace --prompt-permission-mode fail-on-ask"));
  assert.ok(!tirionArguments(60).includes("--resume"));
});

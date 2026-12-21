import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { TirionCli, findingsIn, parseSecretScan } from "./tirionTools.ts";

/** The shape `tirion secrets scan --json` printed for a repository holding a Stripe key. */
const WITH_FINDING = JSON.stringify({
  schema: 1,
  command: "secrets.scan",
  data: {
    outcome: "findings",
    complete: true,
    scanned_files: 3,
    findings: [
      { path: "b.ts", rule_id: "stripe-api-key", rspec_key: "S6732", provider: "Stripe", origin: "sonar", name: "Stripe API Key", line: 1 },
    ],
  },
});
const CLEAN = JSON.stringify({ schema: 1, command: "secrets.scan", data: { outcome: "clean", complete: true, scanned_files: 1, findings: [] } });

test("a scan with findings names the rule and place, not the value", () => {
  const scan = parseSecretScan(WITH_FINDING, 1);
  assert.equal(scan.outcome, "findings");
  assert.deepEqual(scan.findings, [{ path: "b.ts", line: 1, rule: "stripe-api-key", rspec: "S6732", name: "Stripe API Key" }]);
  assert.ok(!JSON.stringify(scan).includes("sk_"));
});

test("a clean scan is clean only with exit 0", () => {
  assert.equal(parseSecretScan(CLEAN, 0).outcome, "clean");
  assert.equal(parseSecretScan(CLEAN, 2).outcome, "unavailable");
});

test("output that is not the scanner's JSON means nothing was checked", () => {
  assert.equal(parseSecretScan("error: index_repository_unavailable", 2).outcome, "unavailable");
  assert.equal(parseSecretScan(JSON.stringify({ data: { outcome: "findings", findings: [] } }), 1).outcome, "unavailable");
});

test("only secrets in the files a change touched count against it", () => {
  const scan = parseSecretScan(WITH_FINDING, 1);
  assert.equal(findingsIn(scan, ["a.ts"]).length, 0);
  assert.equal(findingsIn(scan, ["b.ts"]).length, 1);
});

test("the scan and export run Tirion with its own arguments", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tirion-tools-"));
  const script = path.join(dir, "fake.mjs");
  const body = `const a=process.argv.slice(2); if(a[0]==='secrets'){console.log(${JSON.stringify(CLEAN)});process.exit(0)}
const out=a[a.indexOf('--output')+1]; if(a[0]==='-C'&&a[2]==='sessions'){(await import('node:fs')).writeFileSync(out,'<html></html>');process.exit(0)} process.exit(3)`;
  writeFileSync(script, body);
  const tools = new TirionCli({ command: process.execPath, leadingArgs: [script] });
  assert.equal((await tools.scanSecrets(dir)).outcome, "clean");
  assert.equal(await tools.exportSession(dir, "sess_1", path.join(dir, "t.html")), true);
});

test("a missing program is reported as an unavailable scan", async () => {
  const tools = new TirionCli({ command: path.join(os.tmpdir(), "no-such-tirion-here") });
  assert.equal((await tools.scanSecrets(os.tmpdir())).outcome, "unavailable");
});

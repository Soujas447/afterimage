import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildReport, renderReport, writeReport } from "./report.ts";
import { readRun } from "./run.ts";
import { asSentence } from "./words.ts";

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "test-fixtures", "live-run-2026-12-20");

function withCopy(change: (dir: string) => void): ReturnType<typeof buildReport> {
  const copy = mkdtempSync(path.join(os.tmpdir(), "afterimage-report-"));
  try {
    cpSync(FIXTURE, copy, { recursive: true });
    change(copy);
    return buildReport(readRun(copy));
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

test("the real run reports nothing verified, three attempts and five findings for a person", () => {
  const report = buildReport(readRun(FIXTURE));
  assert.equal(report.verified.length, 0);
  assert.equal(report.attempted.length, 3);
  assert.equal(report.needsPerson.length, 5);
  assert.deepEqual(report.chain, { ok: true, problems: [] });
});

test("every claim in every section carries a ledger hash that exists, except the reported gaps", () => {
  const run = readRun(FIXTURE);
  const hashes = new Set(run.records.map((record) => record.hash));
  const report = buildReport(run);
  const sections = [report.needsPerson, report.verified, report.attempted, report.unresolved, report.neverRan];
  for (const claim of sections.flat()) {
    assert.ok(claim.refs.length > 0, claim.text);
    for (const ref of claim.refs) assert.ok(hashes.has(ref), ref);
  }
  for (const claim of report.wentWrong.filter((item) => item.refs.length === 0)) {
    assert.match(claim.text, /^Not claimed, because no ledger record supports it/);
  }
});

test("a gate that did not run is reported as did not run, never as a pass", () => {
  const report = withCopy((dir) => {
    const file = path.join(dir, "state.json");
    const state = JSON.parse(readFileSync(file, "utf8")) as { investigations: Record<string, { head: string | null; results: Record<string, unknown> }> };
    const inv = Object.values(state.investigations)[0];
    assert.ok(inv !== undefined);
    inv.head = "abc123";
    inv.results = {
      test: { commit: "abc123", status: "passed", summary: "tests passed" },
      gate: { commit: "abc123", status: "unavailable", summary: "AFTERIMAGE_PUBLISH is not 1: nothing was pushed or analysed" },
    };
    writeFileSync(file, JSON.stringify(state));
  });
  const markdown = renderReport(report);
  assert.match(markdown, /SonarQube did not run for/);
  assert.equal(report.verified.length, 0);
  assert.doesNotMatch(markdown, /gate passed/i);
});

test("a broken chain is said first and loudly", () => {
  const report = withCopy((dir) => {
    const file = path.join(dir, "ledger.jsonl");
    writeFileSync(file, readFileSync(file, "utf8").replace("cartographer", "cartographEr"));
  });
  assert.equal(report.chain?.ok, false);
  assert.match(renderReport(report), /LEDGER CHAIN BROKEN/);
});

test("writeReport puts report.md in the run folder", () => {
  const copy = mkdtempSync(path.join(os.tmpdir(), "afterimage-report-"));
  try {
    cpSync(FIXTURE, copy, { recursive: true });
    const file = writeReport(copy);
    assert.equal(file, path.join(copy, "report.md"));
    assert.ok(existsSync(file));
    assert.match(readFileSync(file, "utf8"), /^# AFTERIMAGE report: /);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("asSentence ends a title with exactly one full stop", () => {
  assert.equal(asSentence("Broken on order."), "Broken on order.");
  assert.equal(asSentence("Broken on order"), "Broken on order.");
  assert.equal(asSentence("Really? "), "Really?");
});

test("the tool section counts what the run's files record and invents nothing", () => {
  const plain = buildReport(readRun(FIXTURE));
  assert.equal(plain.tools.omega.receipts.length, 0);
  assert.equal(plain.tools.tirion.transcripts, 0);
  assert.deepEqual(plain.tools.secretScans, {});
  assert.match(renderReport(plain), /secret scan, on SonarQube's secret rules, before any push: not recorded in this run/);
  const receipt = {
    version: 1,
    records: [
      {
        id: "afterimage-finding-1-abc",
        status: "passed",
        passed: true,
        generatedAt: "2026-12-21T03:00:00.000Z",
        fingerprint: "f",
        summary: { integrity: "verified" },
        receipt: { subject: { id: "finding-1", ref: "abc" }, checks: [{ id: "test", status: "passed", summary: "ok" }] },
      },
    ],
  };
  const report = withCopy((dir) => writeFileSync(path.join(dir, "proof-receipts.json"), JSON.stringify(receipt)));
  assert.equal(report.tools.omega.receipts[0]?.integrity, "verified");
  assert.match(renderReport(report), /afterimage-finding-1-abc: passed, integrity verified; test passed/);
});

test("the morning summary is short and counts only what the sections below support", () => {
  const report = buildReport(readRun(FIXTURE));
  assert.ok(report.morning.length >= 3 && report.morning.length <= 5, report.morning.join("\n"));
  assert.match(report.morning[0] ?? "", /^Found \d+ confirmed bugs?: 0 repaired and verified/);
  assert.match(report.morning.join("\n"), /^Needs you: /m);
  const markdown = renderReport(report);
  assert.ok(markdown.indexOf("## Good morning") < markdown.indexOf("## Needs a person"));
});

test("the morning summary says a repair SonarQube never saw is not verified", () => {
  const report = withCopy((dir) => {
    const file = path.join(dir, "state.json");
    const state = JSON.parse(readFileSync(file, "utf8")) as { investigations: Record<string, { repair: string }> };
    const inv = Object.values(state.investigations)[0];
    assert.ok(inv !== undefined);
    inv.repair = "replay-passed-gate-unavailable";
    writeFileSync(file, JSON.stringify(state));
  });
  const summary = report.morning.join("\n");
  assert.match(summary, /1 repaired but not verified: .*SonarQube never reported on them/);
  assert.match(summary, /Needs you: 1 repair branch to review \(nothing was merged\)/);
  assert.doesNotMatch(summary, /critic could not break/);
});

test("a repair that a check turned down is reported under what went wrong", () => {
  const report = withCopy((dir) => {
    const run = readRun(dir);
    const inv = Object.values(run.state?.investigations ?? {})[0];
    assert.ok(inv !== undefined);
    const last = run.records.at(-1);
    assert.ok(last !== undefined);
    const record = { ...last, seq: last.seq + 1, investigationId: inv.id, kind: "fact", message: "replay failed for 151c0ccbb6cc", prev: last.hash };
    writeFileSync(path.join(dir, "ledger.jsonl"), `${readFileSync(path.join(dir, "ledger.jsonl"), "utf8")}${JSON.stringify(record)}\n`);
  });
  const turnedDown = report.wentWrong.filter((item) => /at 151c0ccbb6cc failed its held-out replay/.test(item.text));
  assert.equal(turnedDown.length, 1);
});

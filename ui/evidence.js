// Evidence views: the repair's progress, each attempt and what the checks said about it, the test
// run, the held-out replay and the diff. All of it is read from the run; nothing is summarised
// beyond what the run recorded.

import { h } from "./dom.js";
import { clock, plural } from "./format.js";

const MARKS = {
  passed: "\u2713",
  reached: "\u2713",
  failed: "\u2717",
  "not run": "\u2013",
  "not reached": "\u2013",
  "SonarQube did not run": "?",
};

/** ok, bad, warn or none: the class that colours a state. The mark and the word always go with it. */
export function tone(state) {
  if (state === "passed" || state === "reached" || state === "verified") return "ok";
  if (state === "failed") return "bad";
  return state === "SonarQube did not run" ? "warn" : "none";
}

/** The tone of a repair status: verified is ok, a failed check is bad, a gate that never ran is warn. */
export function repairTone(status) {
  if (status === "verified") return "ok";
  if (typeof status === "string" && status.endsWith("-failed")) return "bad";
  return status === "replay-passed-gate-unavailable" || status === "deferred" ? "warn" : "none";
}

function mark(state) {
  return MARKS[state] ?? "?";
}

/** The repair's steps as one connected strip: proposed, applied, tests, gate, replay, verified. */
export function pipelineStrip(steps, { compact = false } = {}) {
  if (steps === null) return h("p", { class: "empty" }, "No repair was attempted.");
  return h(
    "ol",
    { class: compact ? "pipeline compact" : "pipeline", "aria-label": "Repair progress" },
    steps.map((step) =>
      h(
        "li",
        { class: `pipe ${tone(step.state)}`, title: `${step.name}: ${step.state}` },
        h("span", { class: "pipe-mark", "aria-hidden": "true" }, mark(step.state)),
        compact ? h("span", { class: "visually-hidden" }, `${step.name}: ${step.state}`) : h("span", { class: "pipe-name" }, step.name),
      ),
    ),
  );
}

function checkCell(state, detail) {
  return h("td", { class: `check ${tone(state)}` }, `${mark(state)} ${state}`, detail === null ? null : h("span", { class: "check-detail" }, detail));
}

/** Every commit the repairer made, and the verdict of each check on exactly that commit. */
export function attemptTable(commits) {
  if (commits.length === 0) return h("p", { class: "empty" }, "The repairer made no commit.");
  return h(
    "table",
    { class: "attempts" },
    h("caption", { class: "visually-hidden" }, "Repair attempts and the checks on each"),
    h("thead", null, h("tr", null, ["Attempt", "Commit", "Tests", "SonarQube gate", "Held-out replay"].map((name) => h("th", { scope: "col" }, name)))),
    h(
      "tbody",
      null,
      commits.map((attempt) =>
        h(
          "tr",
          null,
          h("td", { class: "mono" }, `#${attempt.n} `, h("span", { class: "quiet" }, clock(attempt.at))),
          h("td", { class: "mono" }, attempt.commit.slice(0, 12)),
          checkCell(attempt.tests, null),
          checkCell(attempt.gate, null),
          checkCell(attempt.replay, attempt.replayDetail),
        ),
      ),
    ),
  );
}

const SECTION = /^== commit ([0-9a-f]+), exit code (\d+) ==$/;
const TOP_LEVEL = /^(not ok|ok) \d+ - (.+)$/;

/** The last test run in the output: its commit, exit code and top-level results. */
export function lastTestRun(output) {
  let current = null;
  for (const line of output.split("\n")) {
    const section = SECTION.exec(line);
    if (section !== null) current = { commit: section[1], code: Number(section[2]), results: [] };
    const result = TOP_LEVEL.exec(line);
    if (result !== null && current !== null) current.results.push({ ok: result[1] === "ok", name: result[2] });
  }
  return current;
}

/** The test run as a list of results, with the raw output one click away. */
export function testSummary(output) {
  if (output === null) return null;
  const run = lastTestRun(output);
  const raw = h("details", { class: "raw" }, h("summary", null, "Raw output of every run"), h("pre", null, output));
  if (run === null || run.results.length === 0) return raw;
  const failed = run.results.filter((result) => !result.ok).length;
  return [
    h("p", { class: "quiet mono" }, `last run: commit ${run.commit.slice(0, 12)}, exit code ${run.code}, ${plural(run.results.length, "test")}, ${failed} failed`),
    h(
      "ul",
      { class: "test-list" },
      run.results.map((result) => h("li", { class: result.ok ? "ok" : "bad" }, h("span", { class: "pipe-mark", "aria-hidden": "true" }, result.ok ? "\u2713" : "\u2717"), result.ok ? "" : h("span", { class: "visually-hidden" }, "failed: "), result.name)),
    ),
    raw,
  ];
}

/** The held-out replay in words, with the failures it found when it found any. */
export function replaySummary(report) {
  if (report === null) return null;
  const histories = `${report.heldOut} held-out ${report.heldOut === 1 ? "history" : "histories"}`;
  const head = report.passed
    ? `${histories} replayed against the repair; none broke a rule.`
    : `${histories} replayed against the repair; ${plural(report.failures.length, "check")} failed.`;
  return [
    h("p", { class: report.passed ? "lede-small ok" : "lede-small bad" }, head),
    report.failures.length === 0 ? null : h("ul", { class: "claim-list mono" }, report.failures.map((failure) => h("li", null, failure))),
  ];
}

function parseDiff(patch) {
  const files = [];
  let file = null;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git")) {
      file = { name: line.replace(/^diff --git a\/(\S+) b\/\S+$/, "$1"), lines: [], deletes: false };
      files.push(file);
    } else if (file !== null && !line.startsWith("---") && !line.startsWith("+++") && !line.startsWith("index ")) {
      file.lines.push(line);
      if (line.startsWith("-")) file.deletes = true;
    }
  }
  return files;
}

function side(number, text, kind) {
  return h("div", { class: "side" }, h("span", { class: "num" }, number === null ? "" : String(number)), h("span", { class: `code ${kind}`.trim() }, text));
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)/;

function fileRows(file) {
  const rows = [];
  const twoColumns = file.deletes;
  let left = 0;
  let right = 0;
  for (const line of file.lines) {
    const hunk = HUNK.exec(line);
    if (hunk !== null) {
      left = Number(hunk[1]);
      right = Number(hunk[2]);
      rows.push(h("div", { class: "hunk" }, line));
    } else if (line.startsWith("-")) rows.push(side(left++, line.slice(1), "del"), side(null, "", ""));
    else if (line.startsWith("+")) rows.push(...(twoColumns ? [side(null, "", "")] : []), side(right++, line.slice(1), "add"));
    else if (line.startsWith(" ")) rows.push(...(twoColumns ? [side(left++, line.slice(1), "")] : []), side(right++, line.slice(1), ""));
  }
  return rows;
}

/** The repair's diff. A changed file reads before and after; a new file reads as one column. */
export function diffView(patch) {
  if (patch === null) return h("p", { class: "empty" }, "No diff was recorded.");
  return h(
    "div",
    { class: "diff-files" },
    parseDiff(patch).map((file) =>
      h(
        "section",
        { class: file.deletes ? "diff" : "diff single", "aria-label": `Diff of ${file.name}` },
        h("div", { class: "file" }, file.name, h("span", { class: "quiet" }, file.deletes ? "  changed" : "  new file")),
        fileRows(file),
      ),
    ),
  );
}

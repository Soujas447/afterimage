// The screens. Every value comes from the run directory through the read-only API. A missing value
// reads "not recorded" or "not run"; nothing here invents data.

import { enc, get } from "./api.js";
import { h } from "./dom.js";
import { NOT_RUN, clock, json, percent, plural, shortHash, shown, verdictMark, verdictWord, when } from "./format.js";
import { mountHistory } from "./history.js";

const main = () => document.getElementById("main");

function verdict(value) {
  return h("span", { class: `verdict ${value}` }, `${verdictMark(value)} ${verdictWord(value)}`);
}

function hash(value) {
  return h("span", { class: "hash", title: value }, shortHash(value));
}

function empty(text) {
  return h("p", { class: "empty" }, text);
}

function section(title, ...children) {
  return h("li", null, h("h2", null, title), ...children);
}

function showChain(run) {
  const alert = document.getElementById("chain-alert");
  const broken = run.chain !== null && !run.chain.ok;
  alert.hidden = !broken;
  alert.textContent = broken ? `The ledger's hash chain does not verify: ${run.chain.problems.join("; ")}. Nothing below can be trusted.` : "";
  const line = document.getElementById("run-line");
  line.textContent = run.runId === null ? "No run state in this folder." : `run ${run.runId}\n${run.chain === null ? "no ledger" : `${plural(run.chain.records, "record")}, chain ${run.chain.ok ? "intact" : "BROKEN"}`}`;
}

function noRun(run) {
  if (run.hasState) return null;
  return [h("h1", null, "No run here yet"), empty(run.exists ? `${run.dir} has no state.json. ${shown(run.stateProblem, "")}` : `${run.dir} does not exist.`)];
}

function findingRows(findings) {
  if (findings.length === 0) return empty("No findings were recorded.");
  return h(
    "table",
    null,
    h("thead", null, h("tr", null, ["Verdict", "Finding", "History", "Repair"].map((name) => h("th", { scope: "col" }, name)))),
    h(
      "tbody",
      null,
      findings.map((finding) =>
        h(
          "tr",
          { class: "link-row", onclick: () => (location.hash = `#/investigations/${enc(finding.id)}`) },
          h("td", null, verdict(finding.verdict)),
          h("td", { class: "title-cell" }, h("a", { href: `#/investigations/${enc(finding.id)}` }, finding.title), finding.left === null ? null : h("span", { class: "label" }, finding.left)),
          h("td", { class: "mono quiet" }, `${plural(finding.events, "event")}, ${finding.deliveries} ${finding.deliveries === 1 ? "delivery" : "deliveries"}`),
          h("td", null, finding.repairWords),
        ),
      ),
    ),
  );
}

function claimList(claims, nothing) {
  if (claims.length === 0) return empty(nothing);
  return h(
    "ul",
    { class: "claim-list" },
    claims.map((claim) =>
      h(
        "li",
        null,
        h("span", null, claim.subject === null ? claim.text : h("a", { href: `#/investigations/${enc(claim.subject)}` }, claim.text)),
        h("span", null, claim.refs.map((ref) => hash(ref))),
      ),
    ),
  );
}

async function overview() {
  const data = await get("/api/overview");
  showChain(data.run);
  const missing = noRun(data.run);
  if (missing !== null) return missing;
  const drawing = h("div");
  if (data.top !== null) mountHistory(drawing, data.top.history, { small: true });
  const top = data.top === null ? [empty("No open finding.")] : [h("p", { class: "lede" }, data.top.sentence), drawing, h("p", null, h("a", { href: `#/investigations/${enc(data.top.id)}` }, "Open the investigation"))];
  const out = [
    h("p", { class: "eyebrow" }, `${shown(data.run.target)} \u00b7 started ${when(data.run.started)} \u00b7 ${data.run.closed === null ? "still running" : `closed ${when(data.run.closed)}`}`),
    h("h1", null, "The most serious open finding"),
    ...top,
    h("h2", null, "Needs a person"),
    claimList(data.needsPerson, "Nothing is waiting for a person."),
    h("h2", null, "This run"),
    h(
      "dl",
      { class: "facts" },
      h("dt", null, "Rounds"), h("dd", null, shown(data.run.rounds)),
      h("dt", null, "Findings"), h("dd", null, shown(data.run.findings)),
      h("dt", null, "Investigations"), h("dd", null, shown(data.run.investigations)),
      h("dt", null, "Verified repairs"), h("dd", null, shown(data.run.verified)),
      h("dt", null, "Restarts"), h("dd", null, String(Math.max(data.run.boots.length - 1, 0))),
    ),
  ];
  return out;
}

async function investigations() {
  const data = await get("/api/investigations");
  showChain(data.run);
  return noRun(data.run) ?? [h("h1", null, "Investigations"), h("p", { class: "quiet" }, "Confirmed first, then suspicious, then those that need review."), findingRows(data.findings)];
}

function ruleSection(rule) {
  if (rule === null) return empty("The rule is not in this run.");
  return h(
    "dl",
    { class: "facts" },
    h("dt", null, "Rule"), h("dd", null, rule.statement),
    h("dt", null, "Origin"), h("dd", null, rule.origin),
    h("dt", null, "Confidence"), h("dd", null, `${percent(rule.confidence)}${rule.trusted ? ", trusted" : ", not trusted on its own"}`),
    h("dt", null, "Evidence"), h("dd", null, rule.evidence.map((item) => h("div", null, `${item.kind}: ${item.detail}`))),
  );
}

function recordLine(record) {
  return h("li", null, h("span", { class: `label ${record.kind}` }, record.kind), record.message, " ", hash(record.hash));
}

function rootCause(cause) {
  const all = [...cause.facts, ...cause.inferences, ...cause.hypotheses];
  if (all.length === 0) return empty("No diagnosis was recorded.");
  return h("ul", { class: "claim-list" }, all.map(recordLine));
}

function stepList(steps) {
  if (steps === null) return empty("No repair was attempted.");
  return h("ol", { class: "steps" }, steps.map((step) => h("li", null, h("span", { class: "step-name" }, step.name), h("span", { class: `state ${step.state.replaceAll(" ", "-")}` }, step.state))));
}

function stageResult(block, name) {
  if (block.result === null) return empty(`${name}: ${NOT_RUN}.`);
  const words = name === "SonarQube" && block.result.status === "unavailable" ? "SonarQube did not run" : block.result.status;
  return h(
    "p",
    null,
    h("span", { class: `state ${block.result.status}` }, words),
    block.current ? "" : h("span", { class: "quiet" }, " (for an earlier attempt)"),
    ` ${shown(block.result.summary, "")}`,
  );
}

function gateLinks(evidence) {
  return [
    h("dt", null, "Pull request"), h("dd", null, h("a", { href: evidence.pullRequestUrl, rel: "noreferrer" }, evidence.pullRequestUrl)),
    h("dt", null, "Commit"), h("dd", { class: "mono" }, evidence.commit),
    h("dt", null, "Analysed"), h("dd", null, when(evidence.analysisDate)),
    h("dt", null, "Dashboard"), h("dd", null, h("a", { href: evidence.dashboardUrl, rel: "noreferrer" }, evidence.dashboardUrl)),
  ];
}

function sonarSection(sonar) {
  const gate = sonar.gate;
  if (gate === null) return [stageResult(sonar, "SonarQube")];
  if (gate.status === "unavailable") return [stageResult(sonar, "SonarQube"), h("dl", { class: "facts" }, h("dt", null, "Why"), h("dd", null, shown(gate.reason)))];
  const conditions = gate.conditions.map((c) => h("div", { class: "mono" }, `${c.metric}: ${c.status} (${shown(c.actual)} against ${shown(c.threshold)})`));
  const issues = gate.issues.length === 0 ? "none open" : gate.issues.map((issue) => h("div", { class: "mono" }, json(issue)));
  return [
    stageResult(sonar, "SonarQube"),
    h("dl", { class: "facts" }, ...gateLinks(gate.evidence), h("dt", null, "Conditions"), h("dd", null, conditions), h("dt", null, "Issues"), h("dd", null, issues)),
  ];
}

function replaySection(replay) {
  const report = replay.report;
  return [
    stageResult(replay, "Held-out replay"),
    report === null ? null : h("pre", null, json(report)),
  ];
}

function diffView(patch) {
  if (patch === null) return empty("No diff was recorded.");
  const grid = h("div", { class: "diff", role: "table", "aria-label": "Repair diff, before and after" });
  let left = 0;
  let right = 0;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (line.startsWith("diff --git")) grid.append(h("div", { class: "file" }, line.replace(/^diff --git a\/(\S+) b\/\S+$/, "$1")));
    else if (hunk !== null) {
      left = Number(hunk[1]);
      right = Number(hunk[2]);
      grid.append(h("div", { class: "file" }, line));
    } else if (line.startsWith("---") || line.startsWith("+++") || line.startsWith("index ")) continue;
    else if (line.startsWith("-")) grid.append(side(left++, line.slice(1), "del"), side(null, "", ""));
    else if (line.startsWith("+")) grid.append(side(null, "", ""), side(right++, line.slice(1), "add"));
    else if (line.startsWith(" ")) grid.append(side(left++, line.slice(1), ""), side(right++, line.slice(1), ""));
  }
  return grid;
}

function side(number, text, kind) {
  return h("div", { class: "side" }, h("span", { class: "num" }, number === null ? "" : String(number)), h("span", { class: `code ${kind}`.trim() }, text));
}

async function investigation(id) {
  const data = await get(`/api/investigations/${enc(id)}`);
  showChain(data.run);
  const inv = data.investigation;
  const history = h("div");
  mountHistory(history, data.history);
  return [
    h("p", { class: "eyebrow mono" }, data.id),
    h("h1", null, data.title),
    h("p", null, verdict(data.verdict), "  ", inv === null ? "No repair was attempted." : `Repair: ${inv.repairWords}, after ${plural(inv.attempts.length, "attempt")}.`, data.left ? h("span", { class: "label" }, "left for a person") : null),
    history,
    h(
      "ol",
      { class: "sections" },
      section("Rule", ruleSection(data.rule)),
      section("Reproduction", data.reproduction.records.length === 0 ? empty("Not reproduced by the crew.") : h("ul", { class: "claim-list" }, data.reproduction.records.map(recordLine))),
      section("Root cause", h("p", { class: "quiet" }, "Facts were observed; hypotheses were not checked."), rootCause(data.rootCause)),
      section("Repair", stepList(data.repair.steps), diffView(data.repair.diff)),
      section("Tests", stageResult(data.tests, "Tests"), data.tests.output === null ? null : h("pre", null, data.tests.output)),
      section("SonarQube", ...sonarSection(data.sonar)),
      section("Held-out replay", ...replaySection(data.replay)),
      section("Audit trail", data.audit.length === 0 ? empty("No records.") : h("ul", { class: "claim-list" }, data.audit.map((record) => h("li", null, h("span", null, h("span", { class: "mono quiet" }, `${clock(record.at)} `), h("span", { class: `label ${record.kind}` }, record.kind), `${shown(record.role, "system")}: ${record.message}`), hash(record.hash))))),
    ),
  ];
}

async function histories() {
  const data = await get("/api/histories");
  showChain(data.run);
  if (noRun(data.run) !== null) return noRun(data.run);
  return [h("h1", null, "Histories"), h("p", { class: "quiet" }, "Each finding's minimal history. Open one to see it drawn."), h("ul", { class: "claim-list" }, data.findings.map((f) => h("li", null, h("a", { href: `#/histories/${enc(f.id)}` }, f.title), verdict(f.verdict))))];
}

async function historyScreen(id) {
  const data = await get(`/api/histories/${enc(id)}`);
  const slot = h("div");
  mountHistory(slot, data.history);
  return [h("p", { class: "eyebrow mono" }, data.id), h("h1", null, data.title), h("p", null, verdict(data.verdict), " ", h("a", { href: `#/investigations/${enc(data.id)}` }, "Investigation")), slot];
}

async function experiments() {
  const data = await get("/api/experiments");
  showChain(data.run);
  if (noRun(data.run) !== null) return noRun(data.run);
  return [
    h("h1", null, "Experiments"),
    h("p", { class: "quiet" }, "The smallest set of perturbations that still breaks each rule."),
    h(
      "table",
      null,
      h("thead", null, h("tr", null, ["Finding", "Scenario", "Perturbations", "Related histories"].map((n) => h("th", { scope: "col" }, n)))),
      h("tbody", null, data.experiments.map((e) => h("tr", null, h("td", { class: "title-cell" }, h("a", { href: `#/investigations/${enc(e.findingId)}` }, e.title)), h("td", { class: "mono" }, e.experiment.scenarioId), h("td", { class: "mono" }, e.experiment.perturbations.map((p) => p.type).join(", ") || "none"), h("td", null, String(e.related.length))))),
    ),
  ];
}

async function repairs() {
  const data = await get("/api/repairs");
  showChain(data.run);
  if (noRun(data.run) !== null) return noRun(data.run);
  if (data.repairs.length === 0) return [h("h1", null, "Repairs"), empty("No repair was attempted in this run.")];
  return [
    h("h1", null, "Repairs"),
    h("p", { class: "quiet" }, "Verified means tests, the SonarQube gate and the held-out replay all passed for the same commit."),
    ...data.repairs.flatMap((repair) => [
      h("h2", null, h("a", { href: `#/investigations/${enc(repair.id)}` }, shown(repair.title))),
      h("p", null, `${repair.repairWords}, after ${plural(repair.attempts.length, "attempt")}.`),
      stepList(repair.steps),
      diffView(repair.diff),
    ]),
  ];
}

function interruptionBlock(item) {
  return h(
    "div",
    { class: "interruption", role: "group", "aria-label": "Interruption" },
    h("p", null, h("strong", null, "INTERRUPTED"), ` at ${when(item.interruptedAt)} (last record before the restart)`),
    ...item.restored.map((r) => h("p", null, h("strong", null, "CHECKPOINT RESTORED"), ` ${r.investigationId}, checkpoint ${r.checkpoint}, next stage ${shown(r.stage)}. Not run again: ${r.notRunAgain.join(", ") || "nothing"}.`)),
    h("p", null, h("strong", null, "EXECUTION RESUMED"), ` at ${when(item.resumedAt)} `, hash(item.resumedHash)),
  );
}

async function overnight() {
  const data = await get("/api/overnight");
  showChain(data.run);
  if (noRun(data.run) !== null) return noRun(data.run);
  return [
    h("h1", null, "Overnight"),
    h("p", { class: "quiet" }, `${plural(data.run.boots.length, "boot")}; every line is a ledger record.`),
    ...data.hours.map((hour) =>
      h(
        "section",
        { class: "hour" },
        h("h2", null, hour.hour.replace("T", " ")),
        h(
          "ul",
          { class: "log" },
          hour.entries.map((entry) =>
            entry.type === "interruption"
              ? h("li", { class: "log-break" }, interruptionBlock(entry.interruption))
              : h("li", null, h("span", { class: "mono quiet" }, clock(entry.record.at)), h("span", { class: `mono kind-${entry.record.kind}` }, entry.record.kind), h("span", null, `${shown(entry.record.role, "system")}: ${entry.record.message}`), hash(entry.record.hash)),
          ),
        ),
      ),
    ),
  ];
}

async function report() {
  const data = await get("/api/report");
  showChain(data.run);
  if (noRun(data.run) !== null) return noRun(data.run);
  const r = data.report;
  return [
    h("p", { class: "eyebrow" }, `${shown(r.target)} \u00b7 ${when(r.started)} to ${when(r.closed)} \u00b7 ${plural(r.records, "ledger record")}`),
    h("h1", null, "Morning report"),
    h("p", { class: "quiet" }, r.humour),
    h(
      "div",
      { class: "report" },
      h("h2", null, "Needs a person"), claimList(r.needsPerson, "Nothing."),
      h("h2", null, "Verified"), claimList(r.verified, "Nothing was verified."),
      h("h2", null, "Attempted, not verified"), claimList(r.attempted, "Nothing."),
      h("h2", null, "Unresolved"), claimList(r.unresolved, "Nothing."),
      h("h2", null, "What went wrong"), claimList(r.wentWrong, "Nothing recorded."),
      h("h2", null, "Checks that never ran"), claimList(r.neverRan, "Every check ran."),
    ),
    h("h2", null, "report.md"),
    h("pre", null, data.markdown),
  ];
}

async function settings() {
  const data = await get("/api/settings");
  const probe = (p) => h("span", { class: `state ${p.status === "reachable" ? "passed" : "failed"}` }, `${p.status}: ${p.detail}`);
  return [
    h("h1", null, "Settings"),
    h("p", { class: "quiet" }, "Read-only. Change these with environment variables before starting a run."),
    h("h2", null, "SonarQube"),
    h(
      "dl",
      { class: "facts" },
      h("dt", null, "Server"), h("dd", { class: "mono" }, data.sonar.serverUrl),
      h("dt", null, "Project"), h("dd", { class: "mono" }, data.sonar.projectKey),
      h("dt", null, "Base branch"), h("dd", { class: "mono" }, data.sonar.baseBranch),
      h("dt", null, "Publishes pull requests"), h("dd", null, data.sonar.publish ? "yes (AFTERIMAGE_PUBLISH=1); never merges" : "no; the gate reads as did not run"),
      h("dt", null, "Reachable"), h("dd", null, probe(data.reachability.sonar)),
    ),
    h("h2", null, "Tirion"),
    h(
      "dl",
      { class: "facts" },
      h("dt", null, "Command"), h("dd", { class: "mono" }, data.tirion.command),
      h("dt", null, "Extra PATH"), h("dd", { class: "mono" }, shown(data.tirion.extraPath, "none")),
      h("dt", null, "Reachable"), h("dd", null, probe(data.reachability.tirion)),
    ),
  ];
}

const SCREENS = [
  [/^#\/investigations\/(.+)$/, investigation, "#/investigations"],
  [/^#\/histories\/(.+)$/, historyScreen, "#/histories"],
  [/^#\/investigations$/, investigations, "#/investigations"],
  [/^#\/histories$/, histories, "#/histories"],
  [/^#\/experiments$/, experiments, "#/experiments"],
  [/^#\/repairs$/, repairs, "#/repairs"],
  [/^#\/overnight$/, overnight, "#/overnight"],
  [/^#\/report$/, report, "#/report"],
  [/^#\/settings$/, settings, "#/settings"],
  [/^#?\/?(?:overview)?$/, overview, "#/overview"],
];

async function show() {
  const target = main();
  const route = SCREENS.find(([pattern]) => pattern.test(location.hash)) ?? SCREENS.at(-1);
  const [pattern, screen, nav] = route;
  const param = pattern.exec(location.hash)?.[1];
  for (const link of document.querySelectorAll(".nav a")) {
    if (link.getAttribute("href") === nav) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  try {
    const children = await screen(param === undefined ? undefined : decodeURIComponent(param));
    target.replaceChildren(...children.filter((child) => child !== null));
  } catch (error) {
    target.replaceChildren(h("h1", null, "Could not read the run"), empty(error instanceof Error ? error.message : String(error)));
  }
  target.focus({ preventScroll: true });
}

function showReported() {
  show().catch((error) => console.error("AFTERIMAGE could not draw the screen", error));
}

globalThis.addEventListener("hashchange", showReported);
showReported();

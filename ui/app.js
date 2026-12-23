// The screens. Every value comes from the run directory through the read-only API. A missing value
// reads "not recorded" or "not run"; nothing here invents data.

import { enc, get } from "./api.js";
import { h } from "./dom.js";
import { NOT_RUN, clock, percent, plural, shortHash, shown, verdictMark, verdictWord, when } from "./format.js";
import { diffView, repairTone, replaySummary, testSummary } from "./evidence.js";
import { mountHistory } from "./history.js";
import { crewScreen } from "./crew.js";
import { criticSection } from "./critic.js";
import { receiptList, secretScan, tirionSessions, toolPanel } from "./tools.js";
import { attemptCards, badge, combinedCard, fold, repairCards, shortTitle, statTiles, track } from "./visual.js";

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

function showChain(run) {
  const alert = document.getElementById("chain-alert");
  const broken = run.chain !== null && !run.chain.ok;
  alert.hidden = !broken;
  alert.textContent = broken ? `The ledger's hash chain does not verify: ${run.chain.problems.join("; ")}. Nothing below can be trusted.` : "";
  const line = document.getElementById("run-line");
  const chain = run.chain === null ? "no ledger" : `${plural(run.chain.records, "record")} \u00b7 chain ${run.chain.ok ? "intact" : "BROKEN"}`;
  line.replaceChildren(
    ...(run.runId === null
      ? ["No run state in this folder."]
      : [h("span", { class: "run-label" }, "Run"), h("span", null, when(run.started)), h("span", { class: run.chain?.ok === false ? "violation-text" : "quiet" }, chain)]),
  );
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

const REJECTED = new Set(["tests-failed", "gate-failed", "replay-failed"]);

function headline(data) {
  const verified = data.pipeline.filter((row) => row.repair === "verified").length;
  const rejected = data.pipeline.filter((row) => REJECTED.has(row.repair)).length;
  const restarts = Math.max(data.run.boots.length - 1, 0);
  return statTiles([
    { value: verified, label: "verified", tone: verified > 0 ? "ok" : "none", hint: "Passed tests, SonarQube and the held-out replay. Waiting as a pull request; nothing is merged." },
    { value: rejected, label: "rejected by checks", tone: rejected > 0 ? "bad" : "none", hint: "A repair Tirion made that a check refused." },
    { value: data.needsPerson.length, label: "need a person", tone: data.needsPerson.length > 0 ? "warn" : "none" },
    { value: data.run.findings ?? 0, label: "findings", hint: `${plural(data.run.rounds ?? 0, "round")} of exploration` },
    { value: restarts, label: restarts === 1 ? "restart" : "restarts", hint: "Times the process was restarted and resumed from a checkpoint." },
  ]);
}

async function overview() {
  const data = await get("/api/overview");
  showChain(data.run);
  const missing = noRun(data.run);
  if (missing !== null) return missing;
  const drawing = h("div");
  if (data.top !== null) mountHistory(drawing, data.top.history, { small: true });
  const top =
    data.top === null
      ? [empty("No open finding.")]
      : [h("div", { class: "spotlight" }, h("div", null, h("p", { class: "lede" }, data.top.sentence), h("a", { class: "button", href: `#/investigations/${enc(data.top.id)}` }, "Open the investigation \u2192")), drawing)];
  return [
    h("p", { class: "eyebrow" }, `${shown(data.run.target)} \u00b7 ${when(data.run.started)} \u00b7 ${data.run.closed === null ? "running" : "closed"}`),
    h("h1", null, "Overnight"),
    headline(data),
    h("h2", null, "Repairs"),
    repairCards(data.pipeline),
    h("h2", null, "All repairs together"),
    combinedCard(data.combined),
    h("h2", null, "Tools at work"),
    toolPanel(data.tools),
    h("h2", null, "Most serious open finding"),
    ...top,
    h("details", { class: "fold flat" }, h("summary", null, h("span", { class: "fold-title" }, "Needs a person"), badge(String(data.needsPerson.length), data.needsPerson.length > 0 ? "warn" : "ok")), claimList(data.needsPerson, "Nothing is waiting for a person.")),
  ];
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
  return h("li", null, h("span", null, h("span", { class: `label ${record.kind}` }, record.kind), record.message), hash(record.hash));
}

function rootCause(cause) {
  const all = [...cause.facts, ...cause.inferences, ...cause.hypotheses];
  if (all.length === 0) return empty("No diagnosis was recorded.");
  return h("ul", { class: "claim-list" }, all.map(recordLine));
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

const CONDITION_NAMES = {
  new_reliability_rating: "Reliability rating of new code",
  new_security_rating: "Security rating of new code",
  new_maintainability_rating: "Maintainability rating of new code",
  new_duplicated_lines_density: "Duplicated new lines, %",
  new_security_hotspots_reviewed: "Security hotspots reviewed, %",
  new_coverage: "Coverage of new code, %",
};

const MEASURE_NAMES = {
  new_lines: "New lines",
  new_bugs: "Bugs",
  new_vulnerabilities: "Vulnerabilities",
  new_code_smells: "Code smells",
  new_security_hotspots: "Security hotspots",
  new_duplicated_lines_density: "Duplicated, %",
  new_reliability_rating: "Reliability rating",
  new_security_rating: "Security rating",
  new_maintainability_rating: "Maintainability rating",
};

function measureValue(measure) {
  if (measure.metric.endsWith("_rating")) return "ABCDE"[Math.round(Number(measure.value)) - 1] ?? measure.value;
  if (measure.metric.endsWith("_density")) return Number(measure.value).toFixed(1);
  return measure.value;
}

function measureFacts(gate) {
  const measures = gate.measures ?? [];
  if (measures.length === 0) return [];
  const rows = measures.map((m) => h("div", null, `${MEASURE_NAMES[m.metric] ?? m.metric}: `, h("strong", null, measureValue(m))));
  return [h("dt", null, "New code, measured"), h("dd", null, rows)];
}

function sonarSection(sonar) {
  const gate = sonar.gate;
  if (gate === null) return [stageResult(sonar, "SonarQube")];
  if (gate.status === "unavailable") return [stageResult(sonar, "SonarQube"), h("dl", { class: "facts" }, h("dt", null, "Why"), h("dd", null, shown(gate.reason)))];
  const conditions = gate.conditions.map((c) =>
    h("div", { class: c.status === "OK" ? "ok" : "bad" }, `${c.status === "OK" ? "\u2713" : "\u2717"} ${CONDITION_NAMES[c.metric] ?? c.metric}: ${shown(c.actual)} `, h("span", { class: "quiet mono" }, `(${c.metric}, limit ${shown(c.threshold)})`)),
  );
  const issues = gate.issues.length === 0 ? "none open" : gate.issues.map((issue) => h("div", { class: "mono" }, `${issue.component.replace(/^[^:]*:/, "")}${issue.line === null ? "" : `:${issue.line}`}  ${issue.message}`));
  return [
    stageResult(sonar, "SonarQube"),
    h("dl", { class: "facts" }, ...gateLinks(gate.evidence), h("dt", null, "Conditions"), h("dd", null, conditions), h("dt", null, "Issues"), h("dd", null, issues), ...measureFacts(gate)),
  ];
}

function replaySection(replay) {
  const report = replay.report;
  return [
    stageResult(replay, "Held-out replay"),
    replaySummary(report),
  ];
}

function stageBadge(block) {
  const status = block.result?.status;
  if (status === undefined) return badge("not run");
  const shade = { passed: "ok", failed: "bad", unavailable: "warn" }[status] ?? "none";
  return badge(block.current ? status : `${status}, earlier commit`, shade);
}

function secretsBadge(secrets) {
  if (secrets === null || secrets === undefined) return badge("not run");
  if (Array.isArray(secrets.blocking) && secrets.blocking.length > 0) return badge("secret found", "bad");
  return secrets.outcome === "unavailable" ? badge("not run", "warn") : badge("clean", "ok");
}

async function investigation(id) {
  const data = await get(`/api/investigations/${enc(id)}`);
  showChain(data.run);
  const inv = data.investigation;
  const history = h("div");
  mountHistory(history, data.history);
  return [
    h("p", { class: "eyebrow mono", title: data.title }, data.id),
    h("h1", null, shortTitle(data.title)),
    h("p", { class: "status-line" }, verdict(data.verdict), inv === null ? h("span", { class: "chip none" }, "no repair attempted") : h("span", { class: `chip big ${repairTone(inv.repair)}` }, inv.repairWords), data.left ? h("span", { class: "chip warn" }, "left for a person") : null),
    inv === null ? null : track(data.repair.steps),
    history,
    h("h2", null, "Repair attempts"),
    attemptCards(data.attempts),
    h(
      "ol",
      { class: "sections folds" },
      fold("Rule", badge(data.rule === null ? "missing" : percent(data.rule.confidence)), [ruleSection(data.rule)]),
      fold("Reproduction", badge(`${data.reproduction.records.length} records`), [data.reproduction.records.length === 0 ? empty("Not reproduced by the crew.") : h("ul", { class: "claim-list" }, data.reproduction.records.map(recordLine))]),
      fold("Root cause", null, [rootCause(data.rootCause)], { hint: "Facts were observed; hypotheses were not checked." }),
      fold("Tirion sessions", badge(String(Array.isArray(data.tirion?.sessions) ? data.tirion.sessions.length : 0)), [tirionSessions(data.tirion, data.id)], { hint: "A retry continues the previous session. Each transcript is Tirion's own export." }),
      fold("Repair diff", null, [diffView(data.repair.diff)]),
      fold("Tests", stageBadge(data.tests), [stageResult(data.tests, "Tests"), testSummary(data.tests.output)]),
      fold("Secret scan", secretsBadge(data.secrets), [secretScan(data.secrets)], { hint: "Tirion's scanner, on SonarQube's secret rules, reads the repair before anything is pushed." }),
      fold("SonarQube", stageBadge(data.sonar), sonarSection(data.sonar)),
      fold("Held-out replay", stageBadge(data.replay), replaySection(data.replay)),
      data.critic.result === null ? null : fold("Critic", stageBadge(data.critic), [stageResult(data.critic, "Critic"), criticSection(data.critic.reviews, data.id)], { hint: "A second Tirion session proposes histories to break the repair. Only what the lab confirms counts." }),
      fold("Omega proof receipt", badge(String(data.receipts.length), data.receipts.some((r) => r.passed) ? "ok" : "none"), [receiptList(data.receipts)]),
      fold("Audit trail", badge(String(data.audit.length)), [data.audit.length === 0 ? empty("No records.") : h("ul", { class: "claim-list" }, data.audit.map((record) => h("li", null, h("span", null, h("span", { class: "mono quiet" }, `${clock(record.at)} `), h("span", { class: `label ${record.kind}` }, record.kind), `${shown(record.role, "system")}: ${record.message}`), hash(record.hash))))]),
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
    ...data.repairs.flatMap((repair) => [
      h("h2", { class: "repair-heading", title: shown(repair.title) }, h("a", { href: `#/investigations/${enc(repair.id)}` }, shortTitle(repair.title))),
      h("p", { class: "status-line" }, h("span", { class: `chip big ${repairTone(repair.repair)}` }, repair.repairWords), h("span", { class: "quiet mono" }, plural(repair.commits.length, "commit"))),
      track(repair.steps),
      attemptCards(repair.commits),
      h("details", { class: "fold flat" }, h("summary", null, h("span", { class: "fold-title" }, "Diff")), diffView(repair.diff)),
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
    h("ul", { class: "morning" }, r.morning.map((text) => h("li", null, text))),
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

async function crew() {
  const data = await get("/api/crew");
  showChain(data.run);
  return noRun(data.run) ?? crewScreen(data.crew);
}

const SCREENS = [
  [/^#\/investigations\/(.+)$/, investigation, "#/investigations"],
  [/^#\/histories\/(.+)$/, historyScreen, "#/histories"],
  [/^#\/investigations$/, investigations, "#/investigations"],
  [/^#\/histories$/, histories, "#/histories"],
  [/^#\/experiments$/, experiments, "#/experiments"],
  [/^#\/repairs$/, repairs, "#/repairs"],
  [/^#\/overnight$/, overnight, "#/overnight"],
  [/^#\/crew$/, crew, "#/crew"],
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
  globalThis.scrollTo(0, 0);
  target.focus({ preventScroll: true });
}

function showReported() {
  show().catch((error) => console.error("AFTERIMAGE could not draw the screen", error));
}

globalThis.addEventListener("hashchange", showReported);
showReported();

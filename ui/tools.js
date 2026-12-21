// What Tirion, SonarQube and Omega did, as the run recorded it: Tirion's sessions and transcripts,
// the secret scan on SonarQube's rules, the quality gate, and Omega's proof receipts.

import { enc } from "./api.js";
import { h } from "./dom.js";
import { shown } from "./format.js";
import { tone } from "./evidence.js";

function count(value) {
  return typeof value === "number" ? value.toLocaleString("en") : "\u2013";
}

function dollars(micros) {
  return typeof micros === "number" ? `$${(micros / 1_000_000).toFixed(2)}` : "\u2013";
}

function tallyText(tally, none) {
  const parts = Object.entries(tally ?? {}).map(([outcome, n]) => `${n} ${outcome}`);
  return parts.length === 0 ? none : parts.join(", ");
}

function card(name, role, facts) {
  return h(
    "div",
    { class: "tool-card" },
    h("h3", null, name),
    h("p", { class: "quiet" }, role),
    h("dl", { class: "facts" }, facts.flatMap(([term, value]) => [h("dt", null, term), h("dd", null, value)])),
  );
}

/** The overview's three cards. Every number is counted from the run's files. */
export function toolPanel(tools) {
  if (tools === undefined || tools === null) return null;
  const { tirion, omega } = tools;
  const passedReceipts = omega.receipts.filter((receipt) => receipt.passed).length;
  return h(
    "div",
    { class: "tool-cards" },
    card("Tirion", "Writes every repair, headless, in a sandbox with the network closed.", [
      ["Sessions", `${count(tirion.sessions)}, ${count(tirion.resumed)} continuing an earlier one`],
      ["Tokens", `${count(tirion.inputTokens)} in, ${count(tirion.outputTokens)} out`],
      ["Cost", `${dollars(tirion.estimatedUsdMicros)} estimated, ${dollars(tirion.subscriptionCoveredUsdMicros)} covered by the plan`],
      ["Transcripts", count(tirion.transcripts)],
    ]),
    card("SonarQube", "Judges every repair pull request, and its secret rules guard every push.", [
      ["Gate on repair PRs", tallyText(tools.gateChecks, "not run in this run")],
      ["Gate on main", tallyText(tools.baseGate, "not read in this run")],
      ["Secret scan", tallyText(tools.secretScans, "not run in this run")],
    ]),
    card("Omega", "Runs each investigation as a checkpointed workflow and files a proof receipt for each verdict.", [
      ["Proof receipts", `${count(omega.receipts.length)} filed, ${count(passedReceipts)} with every check passed`],
      ["Resumed from a checkpoint", count(omega.checkpointsResumed)],
    ]),
  );
}

function usageOf(session) {
  const usage = session.usage ?? {};
  return `${count(usage.inputTokens)} in / ${count(usage.outputTokens)} out`;
}

/** Each Tirion session of an investigation, with a link to Tirion's own transcript of it. */
export function tirionSessions(tirion, investigationId) {
  const sessions = Array.isArray(tirion?.sessions) ? tirion.sessions : [];
  if (sessions.length === 0) return h("p", { class: "empty" }, "Tirion was not asked to repair this finding.");
  const transcripts = new Set(tirion.transcripts);
  const link = (attempt) => {
    const name = `tirion-session-${attempt}.html`;
    if (!transcripts.has(name)) return h("span", { class: "quiet" }, "not exported");
    return h("a", { href: `/api/evidence/${enc(investigationId)}/${name}`, target: "_blank", rel: "noreferrer" }, "Open transcript");
  };
  return h(
    "table",
    { class: "attempts" },
    h("thead", null, h("tr", null, ["Attempt", "Session", "Result", "Tokens", "Transcript"].map((title) => h("th", { scope: "col" }, title)))),
    h(
      "tbody",
      null,
      sessions.map((session) =>
        h(
          "tr",
          null,
          h("td", null, `#${session.attempt}`),
          h("td", { class: "mono" }, shown(session.sessionId)),
          h("td", { class: `check ${session.status === "completed" ? "ok" : tone(session.status)}` }, shown(session.outcome)),
          h("td", { class: "mono" }, usageOf(session)),
          h("td", null, link(session.attempt)),
        ),
      ),
    ),
  );
}

function scanState(secrets, blocking) {
  if (blocking.length > 0) return "failed";
  return secrets.outcome === "unavailable" ? "not run" : "passed";
}

/** The last secret scan: Tirion's scanner, on SonarQube's secret rules, before the branch was pushed. */
export function secretScan(secrets) {
  if (secrets === null || secrets === undefined) return h("p", { class: "empty" }, "No secret scan is recorded for this repair.");
  const blocking = Array.isArray(secrets.blocking) ? secrets.blocking : [];
  const state = scanState(secrets, blocking);
  return h(
    "div",
    null,
    h("p", null, h("span", { class: `state ${state}` }, blocking.length > 0 ? "secret found" : secrets.outcome), ` ${shown(secrets.detail, "")}`, h("span", { class: "quiet mono" }, ` (commit ${String(secrets.commit).slice(0, 12)})`)),
    blocking.length === 0 ? null : h("ul", null, blocking.map((f) => h("li", { class: "mono" }, `${f.name} (${f.rspec}) at ${f.path}:${f.line ?? "?"}`))),
  );
}

/** Omega's evidence proof receipts for this repair: four checks, each tied to one commit. */
export function receiptList(receipts) {
  if (!Array.isArray(receipts) || receipts.length === 0) return h("p", { class: "empty" }, "No Omega proof receipt was filed for this finding.");
  return receipts.map((receipt) =>
    h(
      "div",
      { class: "receipt" },
      h("p", null, h("span", { class: `state ${receipt.passed ? "passed" : "failed"}` }, receipt.status), " ", h("span", { class: "mono" }, receipt.id), h("span", { class: "quiet" }, ` \u00b7 integrity ${shown(receipt.integrity)} \u00b7 commit ${receipt.commit.slice(0, 12)}`)),
      h("ul", { class: "receipt-checks" }, receipt.checks.map((check) => h("li", { class: `check ${tone(check.status)}` }, `${check.id}: ${check.status}`, h("span", { class: "check-detail" }, check.summary)))),
      h("p", { class: "quiet mono" }, `fingerprint ${receipt.fingerprint.slice(0, 16)}\u2026`),
    ),
  );
}

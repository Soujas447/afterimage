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

function compact(value) {
  if (typeof value !== "number") return "\u2013";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  return value >= 10_000 ? `${Math.round(value / 1000)}k` : value.toLocaleString("en");
}

function total(tally) {
  return Object.values(tally ?? {}).reduce((sum, n) => sum + n, 0);
}

/** A tool card: one big number, then a few small facts. What the tool does is in the tooltip. */
function card(name, role, big, facts) {
  return h(
    "div",
    { class: "tool-card", title: role },
    h("h3", null, name),
    h("p", { class: "tool-big" }, h("span", { class: "stat-value" }, big.value), h("span", { class: "stat-label" }, big.label)),
    h("dl", { class: "tool-facts" }, facts.flatMap(([term, value]) => [h("dt", null, term), h("dd", null, value)])),
  );
}

/** The overview's three cards. Every number is counted from the run's files. */
export function toolPanel(tools) {
  if (tools === undefined || tools === null) return null;
  const { tirion, omega } = tools;
  const passedReceipts = omega.receipts.filter((receipt) => receipt.passed).length;
  const gates = total(tools.gateChecks);
  return h(
    "div",
    { class: "tool-cards" },
    card("Tirion", "Writes every repair, headless, in a sandbox with the network closed.", { value: count(tirion.sessions), label: "repair sessions" }, [
      ["tokens", `${compact(tirion.inputTokens)} in \u00b7 ${compact(tirion.outputTokens)} out`],
      ["resumed", count(tirion.resumed)],
      ["transcripts", count(tirion.transcripts)],
      ["cost", dollars(tirion.estimatedUsdMicros)],
    ]),
    card("SonarQube", "Judges every repair pull request; its secret rules guard every push; the auditor watches main.", { value: gates === 0 ? "\u2013" : `${tools.gateChecks.passed ?? 0}/${gates}`, label: "PR gates passed" }, [
      ["main", tallyText(tools.baseGate, "\u2013")],
      ["secret scans", tallyText(tools.secretScans, "\u2013")],
    ]),
    card("Omega", "Runs each investigation as a checkpointed workflow, carries the crew's mailbox, and files a proof receipt per verdict.", { value: count(omega.receipts.length), label: "proof receipts" }, [
      ["all checks passed", count(passedReceipts)],
      ["resumed from checkpoint", count(omega.checkpointsResumed)],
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

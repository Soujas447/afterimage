// The crew: agents that hand work to each other through Omega's mailbox. Each handoff is
// claimed by the agent it was sent to and acknowledged with the ledger records that back its answer.

import { enc } from "./api.js";
import { h } from "./dom.js";
import { clock } from "./format.js";
import { statTiles } from "./visual.js";

const DUTIES = {
  cartographer: "maps handlers, state writes and candidate rules",
  analyst: "plans exploration and triages findings",
  experimenter: "runs perturbed histories in the lab",
  investigator: "reproduces a finding 3 times out of 3",
  repairer: "Tirion: writes the repair and its regression test",
  verifier: "runs the tests and the held-out replay",
  critic: "Tirion again, as a second agent: tries to break the repair",
  auditor: "reads SonarQube and settles the verdict",
};

/** The agents as a chain, in the order work flows between them. Duties are in tooltips. */
function roleFlow(roles) {
  return h(
    "ol",
    { class: "crew-flow" },
    roles.map((role) =>
      h(
        "li",
        { class: "crew-node", title: DUTIES[role.name] ?? "" },
        h("span", { class: "crew-avatar", "aria-hidden": "true" }, role.name.slice(0, 2)),
        h("strong", null, role.name),
        h("span", { class: "mono quiet" }, `${role.handled} in \u00b7 ${role.sent} out`),
      ),
    ),
  );
}

function refsCell(handoff) {
  if (handoff.refs === 0) return h("td", { class: "quiet" }, "\u2013");
  const whole = handoff.refsFound === handoff.refs;
  const text = `${whole ? "\u2713" : "\u2717"} ${handoff.refsFound}/${handoff.refs} in ledger`;
  return h("td", { class: `check ${whole ? "ok" : "bad"}` }, text);
}

function subjectCell(handoff) {
  if (handoff.subject === "night") return h("td", { class: "quiet" }, "the run");
  return h("td", { class: "mono" }, h("a", { href: `#/investigations/${enc(handoff.subject)}` }, handoff.subject.replace("finding-", "")));
}

/** What was handed over, without repeating the finding's title, which the About column already names. */
function workText(handoff) {
  const prefix = `${handoff.stage}: `;
  return handoff.subject !== "night" && handoff.content.startsWith(prefix) ? "" : handoff.content;
}

function handoffRow(handoff) {
  return h(
    "tr",
    null,
    h("td", { class: "mono quiet" }, clock(handoff.sentAt)),
    subjectCell(handoff),
    h("td", { class: "crew-route" }, h("span", null, handoff.from), h("span", { class: "quiet", "aria-label": "to" }, " \u2192 "), h("strong", null, handoff.to)),
    h("td", { title: handoff.content }, h("span", { class: "label" }, handoff.stage), " ", workText(handoff)),
    h("td", null, handoff.answer ?? h("span", { class: "quiet" }, handoff.status)),
    refsCell(handoff),
  );
}

export function crewScreen(crew) {
  const cited = crew.handoffs.reduce((sum, handoff) => sum + handoff.refs, 0);
  const found = crew.handoffs.reduce((sum, handoff) => sum + handoff.refsFound, 0);
  const table =
    crew.handoffs.length === 0
      ? h("p", { class: "empty" }, "No handoff is recorded in this run.")
      : h(
          "table",
          { class: "attempts crew-table" },
          h("thead", null, h("tr", null, ["Sent", "About", "From \u2192 to", "Work handed over", "Answer", "Evidence"].map((title) => h("th", { scope: "col" }, title)))),
          h("tbody", null, crew.handoffs.map(handoffRow)),
        );
  return [
    h("h1", null, "The crew"),
    statTiles([
      { value: crew.roles.length, label: "agents" },
      { value: crew.handoffs.length, label: "handoffs", hint: "Through Omega's file mailbox: sent, claimed, acknowledged." },
      { value: `${found}/${cited}`, label: "cited records in ledger", tone: found === cited ? "ok" : "bad", hint: "Every answer cites the ledger records behind it; each is looked up in the hash-chained ledger." },
    ]),
    roleFlow(crew.roles),
    h("details", { class: "fold flat", open: true }, h("summary", null, h("span", { class: "fold-title" }, "Every handoff, in order")), table),
  ];
}

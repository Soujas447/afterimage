// The crew: seven agents that hand work to each other through Omega's mailbox. Each handoff is
// claimed by the agent it was sent to and acknowledged with the ledger records that back its answer.

import { enc } from "./api.js";
import { h } from "./dom.js";
import { clock, plural } from "./format.js";

const DUTIES = {
  cartographer: "maps handlers, state writes and candidate rules",
  analyst: "plans exploration and triages findings",
  experimenter: "runs perturbed histories in the lab",
  investigator: "reproduces a finding 3 times out of 3",
  repairer: "Tirion: writes the repair and its regression test",
  verifier: "runs the tests and the held-out replay",
  auditor: "reads SonarQube and settles the verdict",
};

function roleCards(roles) {
  return h(
    "ol",
    { class: "crew-roles" },
    roles.map((role) =>
      h(
        "li",
        { class: "crew-role" },
        h("strong", null, role.name),
        h("span", { class: "quiet" }, DUTIES[role.name] ?? ""),
        h("span", { class: "mono" }, `${role.sent} sent \u00b7 ${role.handled} handled`),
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

function handoffRow(handoff) {
  return h(
    "tr",
    null,
    h("td", { class: "mono quiet" }, clock(handoff.sentAt)),
    subjectCell(handoff),
    h("td", { class: "crew-route" }, h("span", null, handoff.from), h("span", { class: "quiet", "aria-label": "to" }, " \u2192 "), h("strong", null, handoff.to)),
    h("td", null, h("span", { class: "label" }, handoff.stage), " ", handoff.content),
    h("td", null, handoff.answer ?? h("span", { class: "quiet" }, handoff.status)),
    refsCell(handoff),
  );
}

export function crewScreen(crew) {
  const cited = crew.handoffs.reduce((sum, handoff) => sum + handoff.refs, 0);
  const found = crew.handoffs.reduce((sum, handoff) => sum + handoff.refsFound, 0);
  return [
    h("h1", null, "The crew"),
    h("p", { class: "lede" }, `${plural(crew.handoffs.length, "handoff")} between seven agents, through Omega's mailbox. Every answer cites the ledger records behind it: ${found} of ${cited} cited records are in this run's hash-chained ledger.`),
    roleCards(crew.roles),
    h("h2", null, "Every handoff, in order"),
    crew.handoffs.length === 0
      ? h("p", { class: "empty" }, "No handoff is recorded in this run.")
      : h(
          "table",
          { class: "attempts crew-table" },
          h("thead", null, h("tr", null, ["Sent", "About", "From \u2192 to", "Work handed over", "Answer", "Evidence"].map((title) => h("th", { scope: "col" }, title)))),
          h("tbody", null, crew.handoffs.map(handoffRow)),
        ),
  ];
}

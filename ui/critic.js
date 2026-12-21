// What the critic proposed against a repair, and what the lab found when it ran each history.

import { enc } from "./api.js";
import { h } from "./dom.js";
import { badge } from "./visual.js";

function describe(step) {
  const other = step.afterEventId ? ` after ${step.afterEventId}` : step.beforeEventId ? ` before ${step.beforeEventId}` : "";
  const effect = step.effectIndex === undefined ? "" : ` ${step.effectIndex}`;
  return `${step.type}${effect} ${step.eventId}${other}`;
}

function verdictOf(outcome) {
  if (!outcome.ran) return badge("not run", "warn");
  return outcome.problems.length === 0 ? badge("held", "ok") : badge("broke", "bad");
}

function outcomeRow(outcome) {
  return h(
    "li",
    null,
    h(
      "div",
      null,
      verdictOf(outcome),
      ` ${outcome.reason} `,
      h("span", { class: "mono quiet" }, outcome.perturbations.map(describe).join(" + ")),
      outcome.problems.length === 0 ? null : h("div", null, `The lab found: ${outcome.problems.join("; ")}`),
    ),
  );
}

function review(item, id) {
  const commit = item.commit.slice(0, 12);
  const transcript = item.answer.sessionId === null ? null : h("a", { href: `/api/evidence/${enc(id)}/critic-session-${commit}.html`, target: "_blank", rel: "noreferrer" }, "transcript");
  return [
    h("p", { class: "quiet" }, h("span", { class: "mono" }, commit), " ", transcript),
    item.outcomes.length === 0 ? h("p", { class: "empty" }, "No history was tried.") : h("ul", { class: "claim-list" }, item.outcomes.map(outcomeRow)),
  ];
}

export function criticSection(reviews, id) {
  return h("div", null, reviews.flatMap((item) => review(item, id)));
}

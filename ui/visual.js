// Visual building blocks: number tiles, the repair track, attempt cards, a replay bar and folding
// sections. They carry the same facts as before in fewer words; detail sits in tooltips and folds.

import { enc } from "./api.js";
import { h } from "./dom.js";
import { clock } from "./format.js";
import { repairTone, tone } from "./evidence.js";

const STEP_LABELS = {
  proposed: "Tirion",
  applied: "Commit",
  "tests passed": "Tests",
  "gate passed": "SonarQube",
  "replay passed": "Replay",
  "critic answered": "Critic",
  verified: "Verified",
};

const MARKS = { ok: "\u2713", bad: "\u2717", warn: "?", none: "" };

/** Big numbers with a short label each. `tone` colours the number: ok, bad, warn or none. */
export function statTiles(tiles) {
  return h(
    "div",
    { class: "stats" },
    tiles.map((tile) => h("div", { class: `stat ${tile.tone ?? "none"}`, title: tile.hint ?? null }, h("span", { class: "stat-value" }, String(tile.value)), h("span", { class: "stat-label" }, tile.label))),
  );
}

/** The repair as a track of nodes: Tirion, commit, tests, SonarQube, replay, verified. */
export function track(steps, { compact = false } = {}) {
  if (steps === null) return h("p", { class: "empty" }, "No repair was attempted.");
  return h(
    "ol",
    { class: compact ? "track compact" : "track", "aria-label": "Repair progress" },
    steps.map((step) => {
      const state = tone(step.state);
      const label = STEP_LABELS[step.name] ?? step.name;
      return h(
        "li",
        { class: `node ${state}`, title: `${label}: ${step.state}` },
        h("span", { class: "dot", "aria-hidden": "true" }, MARKS[state]),
        h("span", { class: compact ? "visually-hidden" : "node-label" }, compact ? `${label}: ${step.state}` : label),
      );
    }),
  );
}

/** The short form of a finding title: the rule, without the "Broken on ..." sentence. */
export function shortTitle(title) {
  if (typeof title !== "string") return "Untitled finding";
  const cut = title.indexOf(" Broken ");
  return cut < 0 ? title : title.slice(0, cut);
}

/** One card per finding handed to Tirion: its rule, its track and how it ended. */
export function repairCards(rows) {
  if (rows.length === 0) return h("p", { class: "empty" }, "No finding was handed to the repairer.");
  return h(
    "div",
    { class: "repair-cards" },
    rows.map((row) =>
      h(
        "a",
        { class: `repair-card ${repairTone(row.repair)}`, href: `#/investigations/${enc(row.id)}`, title: row.title ?? "" },
        h("span", { class: "repair-title" }, shortTitle(row.title)),
        track(row.steps),
        h("span", { class: "repair-foot" }, h("span", { class: `chip ${repairTone(row.repair)}` }, row.repairWords), h("span", { class: "quiet mono" }, `${row.commits.length} commit${row.commits.length === 1 ? "" : "s"}`)),
      ),
    ),
  );
}

const REPLAY_WORDS = /ran (\d+) histories and found (no|\d+) problems?/;

/** The held-out replay as a bar: how many histories held and how many broke. */
export function replayBar(detail) {
  const match = REPLAY_WORDS.exec(detail ?? "");
  if (match === null) return null;
  const total = Number(match[1]);
  const broken = match[2] === "no" ? 0 : Number(match[2]);
  const bar = h("span", { class: "bar", role: "img", "aria-label": `${broken} of ${total} held-out histories broke a rule` });
  const fill = h("span", { class: broken === 0 ? "bar-fill ok" : "bar-fill bad" });
  fill.style.width = `${Math.max(((total - broken) / Math.max(total, 1)) * 100, 2)}%`;
  bar.append(fill);
  return h("span", { class: "bar-row" }, bar, h("span", { class: "mono quiet" }, broken === 0 ? `${total}/${total} held` : `${broken} of ${total} broke`));
}

function chip(name, state) {
  const shade = tone(state);
  return h("span", { class: `chip ${shade}`, title: `${name}: ${state}` }, `${MARKS[shade] || "\u2013"} ${name}`);
}

/** Every commit Tirion made, as a card with the verdict of each check on exactly that commit. */
export function attemptCards(commits) {
  if (commits.length === 0) return h("p", { class: "empty" }, "The repairer made no commit.");
  return h(
    "ol",
    { class: "attempt-cards" },
    commits.map((attempt) =>
      h(
        "li",
        { class: "attempt-card" },
        h("span", { class: "attempt-head" }, h("strong", null, `#${attempt.n}`), h("span", { class: "mono quiet", title: attempt.commit }, `${attempt.commit.slice(0, 8)} \u00b7 ${clock(attempt.at)}`)),
        h("span", { class: "chips" }, chip("Tests", attempt.tests), chip("SonarQube", attempt.gate), chip("Replay", attempt.replay), attempt.critic === "not run" ? null : chip("Critic", attempt.critic)),
        replayBar(attempt.replayDetail),
      ),
    ),
  );
}

/** A section that folds. The summary shows its title and one badge; the detail opens on demand. */
export function fold(title, badge, children, { open = false, hint = null } = {}) {
  return h(
    "li",
    null,
    h("details", { class: "fold", open }, h("summary", { title: hint }, h("span", { class: "fold-title" }, title), badge ?? null), ...children),
  );
}

/** A small status word for a fold's summary. */
export function badge(text, shade = "none") {
  return h("span", { class: `chip ${shade}` }, text);
}

const CHECK_NAMES = [["test", "Tests"], ["replay", "Replay"], ["gate", "SonarQube"]];

function combinedNotes(combined) {
  const left = combined.leftOut.map((item) => h("li", null, h("span", { class: "chip warn" }, "left out"), ` ${shortTitle(item.title)}`));
  const surfaced = combined.surfaced.map((title) => h("li", null, h("span", { class: "chip bad" }, "surfaced"), ` ${shortTitle(title)}`));
  const merged = combined.reapplied.map((title) => h("li", null, h("span", { class: "chip ok" }, "merged by Tirion"), ` ${shortTitle(title)}`));
  return left.length + surfaced.length + merged.length === 0 ? "" : h("ul", { class: "combined-notes" }, merged, left, surfaced);
}

/** Every verified repair on one branch: how many, how the branch was judged, and the one pull request to review. */
export function combinedCard(combined) {
  if (combined === null) return h("p", { class: "empty" }, "The repairs have not been tried together.");
  const link =
    combined.pullRequestUrl === null
      ? h("span", { class: "mono quiet" }, combined.branch)
      : h("a", { class: "button", href: combined.pullRequestUrl, rel: "noreferrer" }, "One pull request to review \u2192");
  const faults = combined.surfaced.length;
  return h(
    "div",
    { class: `combined ${repairTone(combined.repair)}` },
    h("div", { class: "combined-count" }, h("span", { class: "stat-value" }, String(combined.included)), h("span", { class: "stat-label" }, "repairs, one branch")),
    h(
      "div",
      { class: "combined-body" },
      h("span", { class: "chips", title: combined.replay }, CHECK_NAMES.map(([key, name]) => chip(name, combined.checks[key])), h("span", { class: `chip ${faults === 0 ? "ok" : "bad"}` }, `${faults} new faults`)),
      combinedNotes(combined),
      link,
    ),
  );
}

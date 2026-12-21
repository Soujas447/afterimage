// The causal history: the drawing, its controls, the inspector and the same data as a table.
// Upper rail: events in the order they were created. Lower rail: deliveries in the order they were
// processed. A vertical thread is an undisturbed delivery, a slant is a late one, a fork a duplicate.

import { h, s } from "./dom.js";
import { json, shown } from "./format.js";
import { layoutHistory, moveSelection, relatedTo } from "./layout.js";
import { drawScene } from "./scene.js";

const ANIMATION_MS = 400;
const FULL = { right: 170, trackGap: 128 };
const SMALL = { pitch: 34, left: 24, arcArea: 64, threadGap: 84, trackGap: 48, row: 30 };

function announce(text) {
  const live = document.getElementById("announce");
  if (live !== null) live.textContent = text;
}

function reducedMotion() {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function narrowScreen() {
  return globalThis.matchMedia?.("(max-width: 900px)").matches === true;
}

/** Moves the drawing between the history as it happened (0) and the nearest valid one (1). */
function animate(place, from, to) {
  if (reducedMotion()) {
    place(to);
    return;
  }
  let start = null;
  const step = (now) => {
    start ??= now;
    const progress = Math.min((now - start) / ANIMATION_MS, 1);
    const eased = progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2;
    place(from + (to - from) * eased);
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function entityKeys(view) {
  const keys = new Set();
  for (const delivery of view.deliveries) {
    for (const t of delivery.transitions) keys.add(`${t.entityKind}:${t.entityId}`);
  }
  return [...keys].sort((a, b) => (a < b ? -1 : Number(a > b)));
}

function eventTouches(view, eventId, entity) {
  return view.deliveries.some(
    (delivery) => delivery.eventId === eventId && delivery.transitions.some((t) => `${t.entityKind}:${t.entityId}` === entity),
  );
}

function deliveryWords(delivery) {
  const parts = [];
  if (delivery.attempt > 1) parts.push(`attempt ${delivery.attempt}`);
  if (delivery.cause !== "nominal") parts.push(delivery.cause);
  if (!delivery.acknowledged) parts.push("not acknowledged");
  return parts.length === 0 ? "on time, acknowledged" : parts.join(", ");
}

function transitionWords(transitions) {
  if (transitions.length === 0) return "no state change";
  return transitions.map((t) => `${t.entityKind} ${t.entityId}: ${shown(t.from, "new")} \u2192 ${t.to}`).join("; ");
}

function refsFor(view, eventType) {
  return view.refs.filter((ref) => ref.symbol?.includes(eventType) || ref.file.includes(eventType.split(".")[0] ?? ""));
}

function inspectorFor(view, selection) {
  const { eventId } = relatedTo(view, selection);
  const event = view.events.find((candidate) => candidate.id === eventId);
  if (event === undefined) {
    return [h("h3", null, "Nothing selected"), h("p", { class: "quiet" }, "Select an event or a delivery, or focus the drawing and use the arrow keys.")];
  }
  const deliveries = view.deliveries.filter((delivery) => delivery.eventId === event.id);
  const broken = view.violations.filter((violation) => deliveries.some((delivery) => delivery.seq === violation.deliverySeq));
  const created = view.events.indexOf(event) + 1;
  const processed = deliveries.map((delivery) => `p${view.deliveries.indexOf(delivery) + 1}`).join(", ") || "never";
  return [
    h("h3", null, event.type),
    h(
      "dl",
      { class: "facts" },
      h("dt", null, "Event"), h("dd", { class: "mono" }, event.id),
      h("dt", null, "Source"), h("dd", null, shown(event.source)),
      h("dt", null, "Created"), h("dd", { class: "mono" }, `c${created}`),
      h("dt", null, "Processed"), h("dd", { class: "mono" }, processed),
      ...deliveries.flatMap((delivery) => [
        h("dt", null, `p${view.deliveries.indexOf(delivery) + 1}`),
        h("dd", null, `${deliveryWords(delivery)}. ${transitionWords(delivery.transitions)}`, delivery.error === null ? null : h("span", { class: "violation-text" }, ` Error: ${delivery.error}`)),
      ]),
    ),
    ...broken.map((violation) =>
      h(
        "div",
        { class: "violation-block" },
        h("p", null, h("span", { class: "label violation-text" }, "Rule broken"), h("span", { class: "mono" }, violation.invariantId)),
        h("p", null, shown(violation.statement, "The rule is not in this run.")),
        h("p", { class: "violation-text" }, violation.explanation),
      ),
    ),
    h("p", { class: "eyebrow" }, "Payload"),
    h("pre", null, json(event.payload)),
    ...sourceLines(refsFor(view, event.type)),
  ];
}

function sourceLines(refs) {
  if (refs.length === 0) return [];
  return [
    h("p", { class: "eyebrow" }, "Source"),
    h("ul", { class: "claim-list mono" }, refs.map((ref) => h("li", null, `${ref.file}:${ref.line}${ref.symbol === undefined ? "" : `  ${ref.symbol}`}`))),
  ];
}

function legend() {
  const swatch = (child) => s("svg", { width: 26, height: 12, "aria-hidden": "true" }, child);
  return h(
    "div",
    { class: "legend history-svg" },
    h("span", null, swatch(s("line", { class: "thread", x1: 13, y1: 0, x2: 13, y2: 12 })), "on time"),
    h("span", null, swatch(s("line", { class: "thread slant", x1: 4, y1: 0, x2: 22, y2: 12 })), "late (slant)"),
    h("span", null, swatch(s("path", { class: "thread fork", d: "M13 0 L4 12 M13 0 L22 12", fill: "none" })), "duplicate (fork)"),
    h("span", null, swatch(s("line", { class: "arc", x1: 0, y1: 6, x2: 26, y2: 6 })), "observed cause"),
    h("span", null, swatch(s("line", { class: "arc", x1: 0, y1: 6, x2: 26, y2: 6, "stroke-dasharray": "5 4" })), "inferred cause"),
    h("span", null, swatch(s("rect", { class: "delivery-box violated", x: 7, y: 0, width: 12, height: 12 })), "rule broken here"),
  );
}

function historyTable(view, filter) {
  const rows = view.deliveries
    .filter((delivery) => filter.visibleDelivery(delivery))
    .map((delivery) => {
      const event = view.events.find((candidate) => candidate.id === delivery.eventId);
      const broken = view.violations.filter((violation) => violation.deliverySeq === delivery.seq);
      return h(
        "tr",
        null,
        h("td", { class: "mono" }, `p${view.deliveries.indexOf(delivery) + 1}`),
        h("td", { class: "mono" }, event === undefined ? "" : `c${view.events.indexOf(event) + 1}`),
        h("td", null, event?.type ?? ""),
        h("td", null, deliveryWords(delivery)),
        h("td", null, transitionWords(delivery.transitions)),
        h("td", { class: broken.length > 0 ? "violation-text" : "quiet" }, broken.length > 0 ? broken.map((v) => v.explanation).join(" ") : "none"),
      );
    });
  return h(
    "table",
    { class: "history-table" },
    h("caption", { class: "visually-hidden" }, "Deliveries in the order they were processed"),
    h("thead", null, h("tr", null, ["Processed", "Created", "Event", "Delivery", "State", "Rule broken"].map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", null, rows),
  );
}

/** Which events and deliveries the entity and event-type filters leave in view. */
function makeFilter(view, state) {
  const visibleEvent = (event) =>
    (state.type === "" || event.type === state.type) && (state.entity === "" || eventTouches(view, event.id, state.entity));
  const byId = new Map(view.events.map((event) => [event.id, event]));
  return {
    visibleEvent,
    visibleDelivery: (delivery) => {
      const event = byId.get(delivery.eventId);
      return event !== undefined && visibleEvent(event);
    },
  };
}

function controls(view, state, onChange) {
  const types = [...new Set(view.events.map((event) => event.type))].sort((a, b) => (a < b ? -1 : Number(a > b)));
  const select = (label, name, values) =>
    h(
      "label",
      null,
      label,
      h(
        "select",
        { onchange: (event) => onChange({ [name]: event.target.value }) },
        h("option", { value: "" }, "all"),
        values.map((value) => h("option", { value, selected: state[name] === value }, value)),
      ),
    );
  const toggle = (label, name, title) =>
    h("button", { type: "button", "aria-pressed": String(state[name]), title, onclick: () => onChange({ [name]: !state[name] }) }, label);
  return h(
    "div",
    { class: "history-bar" },
    select("Entity", "entity", entityKeys(view)),
    select("Event type", "type", types),
    toggle("Valid order", "valid", "Redraw the threads as the nearest valid history"),
    toggle("Table", "table", "Show the same history as a table"),
    h("span", { class: "quiet mono" }, `${view.events.length} events, ${view.deliveries.length} deliveries, ${view.perturbations.length} perturbations`),
  );
}

function applyFocus(scene, view, selection, filter) {
  const related = selection === null ? null : relatedTo(view, selection);
  const dim = (on) => (on ? "dim" : "");
  for (const { el, event } of scene.events) {
    el.classList.toggle("hidden", !filter.visibleEvent(view.events[event.index]));
    el.classList.toggle("dim", related !== null && !related.events.has(event.id));
    el.classList.toggle("selected", related !== null && selection.rail === "upper" && selection.index === event.index);
  }
  for (const { el, delivery } of scene.deliveries) {
    el.classList.toggle("hidden", !filter.visibleDelivery(view.deliveries[delivery.index]));
    el.classList.toggle("dim", related !== null && !related.deliveries.has(delivery.seq));
    el.classList.toggle("selected", related !== null && selection.rail === "lower" && selection.index === delivery.index);
  }
  for (const { el, thread } of scene.threads) {
    el.setAttribute("class", ["thread", thread.shape, dim(related !== null && !related.deliveries.has(thread.seq)), related?.eventId === thread.eventId ? "selected" : ""].join(" ").trim());
  }
  for (const { el, arc } of scene.arcs) {
    el.classList.toggle("dim", related !== null && !(related.eventId === arc.from || related.eventId === arc.to));
  }
}

function selectionWords(view, selection) {
  if (selection.rail === "upper") {
    const event = view.events[selection.index];
    return event === undefined ? "" : `Created ${selection.index + 1} of ${view.events.length}: ${event.type}`;
  }
  const delivery = view.deliveries[selection.index];
  const event = view.events.find((candidate) => candidate.id === delivery?.eventId);
  const broken = view.violations.some((violation) => violation.deliverySeq === delivery?.seq) ? ", rule broken here" : "";
  return delivery === undefined ? "" : `Processed ${selection.index + 1} of ${view.deliveries.length}: ${event?.type ?? ""}, ${deliveryWords(delivery)}${broken}`;
}

/** Puts an interactive history into `container`. `small` draws the compact overview version. */
export function mountHistory(container, view, { small = false } = {}) {
  const state = { entity: "", type: "", valid: false, table: !small && narrowScreen(), selection: null };
  const layout = layoutHistory(view, small ? SMALL : FULL);
  const { svg, scene, place } = drawScene(layout, view, !small);
  // Fill the space a short history leaves, up to a limit so labels stay a sensible size; a long one
  // keeps its own width and scrolls. CSSOM properties are allowed by the page's CSP.
  svg.style.width = `min(100%, ${Math.round(layout.width * (small ? 1.1 : 1.2))}px)`;
  svg.style.minWidth = `${Math.round(layout.width * (small ? 0.6 : 1))}px`;
  svg.style.height = "auto";
  svg.setAttribute("aria-label", `Causal history of ${view.scenarioId}: ${view.events.length} events created, ${view.deliveries.length} deliveries processed`);
  const canvas = h("div", { class: "history-canvas", tabindex: small ? null : "0" }, svg);
  const inspector = h("aside", { class: "inspector", "aria-label": "Inspector" });
  const body = h("div", { class: "history-body" }, canvas, small ? null : inspector);
  const root = h("section", { class: small ? "history small" : "history" });
  let position = 0;

  const render = () => {
    const filter = makeFilter(view, state);
    applyFocus(scene, view, state.selection, filter);
    if (small) return;
    inspector.replaceChildren(...inspectorFor(view, state.selection ?? { rail: "upper", index: -1 }));
    canvas.replaceChildren(state.table ? historyTable(view, filter) : svg);
  };
  const select = (selection) => {
    state.selection = selection;
    if (selection !== null) announce(selectionWords(view, selection));
    render();
  };
  const change = (patch) => {
    const before = state.valid;
    Object.assign(state, patch);
    if (state.valid !== before) {
      animate(place, position, state.valid ? 1 : 0);
      position = state.valid ? 1 : 0;
      announce(state.valid ? "Showing the nearest valid order" : "Showing the order as it happened");
    }
    root.replaceChildren(controls(view, state, change), body, legend());
    render();
  };

  if (!small) {
    scene.events.forEach(({ el, event }) => el.addEventListener("click", () => select({ rail: "upper", index: event.index })));
    scene.deliveries.forEach(({ el, delivery }) => el.addEventListener("click", () => select({ rail: "lower", index: delivery.index })));
    canvas.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        select(null);
        announce("Selection cleared");
        return;
      }
      if (!event.key.startsWith("Arrow")) return;
      event.preventDefault();
      select(moveSelection(view, state.selection ?? { rail: "lower", index: -1 }, event.key));
    });
    change({});
  } else {
    root.replaceChildren(body);
  }
  container.replaceChildren(root);
}

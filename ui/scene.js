// Draws a laid-out history as SVG. A scene holds the elements and one function, `place(t)`, that
// moves everything between the history as it happened (t = 0) and the nearest valid one (t = 1).

import { s } from "./dom.js";

const lerp = (a, b, t) => a + (b - a) * t;
const short = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}\u2026` : text);

function threadPath(x1, x2, y1, y2) {
  const mid = (y1 + y2) / 2;
  return `M${x1} ${y1} C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`;
}

function arcPath(x1, x2, y, height) {
  const top = y - height;
  return `M${x1} ${y} C${x1} ${top} ${x2} ${top} ${x2} ${y}`;
}

function drawArcs(layout, scene) {
  for (const arc of layout.arcs) {
    const title = s("title", null, `${arc.kind === "observed" ? "Observed" : "Inferred"} cause: ${arc.from} caused ${arc.to}`);
    const el = s("path", { class: `arc ${arc.kind}`, fill: "none", "stroke-dasharray": arc.kind === "inferred" ? "5 4" : null }, title);
    scene.arcs.push({ el, arc });
    scene.updaters.push((t) =>
      el.setAttribute("d", arcPath(lerp(arc.x1, arc.x1Valid, t), lerp(arc.x2, arc.x2Valid, t), layout.upperY - 10, arc.height)),
    );
  }
}

function drawThreads(layout, scene) {
  for (const thread of layout.threads) {
    const el = s("path", { class: `thread ${thread.shape}`, fill: "none" });
    scene.threads.push({ el, thread });
    scene.updaters.push((t) => {
      const kept = thread.x2Valid !== null;
      el.setAttribute("d", threadPath(lerp(thread.x1, thread.x1Valid, t), lerp(thread.x2, kept ? thread.x2Valid : thread.x2, t), layout.upperY, layout.lowerY));
      el.setAttribute("opacity", kept ? "1" : String(1 - 0.85 * t));
    });
  }
}

function drawEvents(layout, scene, labels) {
  for (const event of layout.events) {
    const title = s("title", null, `${event.type} (${event.id}), created ${event.index + 1}`);
    const dot = s("circle", { class: "event-dot", cx: 0, cy: layout.upperY, r: 6 });
    const parts = [title, dot];
    if (labels) parts.push(s("text", { class: "idx", x: 9, y: layout.upperY + 17 }, `c${event.index + 1}`));
    const el = s("g", { class: "node event" }, ...parts);
    scene.events.push({ el, event });
    scene.updaters.push((t) => el.setAttribute("transform", `translate(${lerp(event.x, event.xValid, t)} 0)`));
  }
}

function drawDeliveries(layout, scene, labels, byId) {
  for (const delivery of layout.deliveries) {
    const type = byId.get(delivery.eventId)?.type ?? "";
    const cls = ["delivery-box", delivery.repeat ? "repeat" : "", delivery.acknowledged ? "" : "unacked", delivery.violated ? "violated" : ""];
    const title = s("title", null, `Processed ${delivery.index + 1}: ${type} (${delivery.eventId})`);
    const box = s("rect", { class: cls.filter(Boolean).join(" "), x: -6, y: layout.lowerY - 6, width: 12, height: 12 });
    const parts = [title, box];
    if (labels) parts.push(...deliveryLabels(layout, delivery, type));
    const el = s("g", { class: "node delivery" }, ...parts);
    scene.deliveries.push({ el, delivery });
    scene.updaters.push((t) => {
      const target = delivery.xValid ?? delivery.x;
      el.setAttribute("transform", `translate(${lerp(delivery.x, target, t)} 0)`);
      el.setAttribute("opacity", delivery.xValid === null ? String(1 - 0.85 * t) : "1");
    });
  }
}

function deliveryLabels(layout, delivery, type) {
  const marks = [s("text", { class: "idx", x: 9, y: layout.lowerY - 9 }, `p${delivery.index + 1}`)];
  const tag = [delivery.repeat ? "repeat" : "", delivery.acknowledged ? "" : "not acknowledged", delivery.violated ? "VIOLATION" : ""].filter(Boolean).join(", ");
  marks.push(s("text", { class: "type", x: 0, y: 0, transform: `translate(4 ${layout.lowerY + 20}) rotate(38)` }, short(type, 18)));
  if (tag !== "") marks.push(s("text", { class: delivery.violated ? "flag violation" : "flag", x: -6, y: layout.lowerY - 22 }, tag));
  return marks;
}

function drawTracks(layout, scene, labels) {
  for (const track of layout.tracks) {
    const group = s("g", { class: "track", "data-entity": track.key });
    if (labels) group.append(s("text", { class: "track-label", x: 8, y: track.y + 4 }, short(track.key, 20)));
    for (const segment of track.segments) group.append(...segmentParts(segment, track.y));
    for (const change of track.breaks) group.append(...breakParts(change, track.y));
    scene.tracks.push({ el: group, track });
  }
}

function segmentParts(segment, y) {
  const width = Math.max(segment.x2 - segment.x1, 1);
  const rect = s("rect", { class: "segment", x: segment.x1, y: y - 11, width, height: 22 }, s("title", null, `state ${segment.state}`));
  const label = s("text", { class: "segment-text", x: segment.x1 + 6, y: y + 4 }, width > 60 ? short(segment.state, Math.floor((width - 8) / 7)) : "");
  return [rect, label];
}

function breakParts(change, y) {
  const x = change.x;
  const text = `${change.from} \u2192 ${change.to}`;
  return [
    s("line", { class: "break-line", x1: x - 5, y1: y - 15, x2: x + 5, y2: y + 15 }),
    s("line", { class: "break-line", x1: x + 5, y1: y - 15, x2: x - 5, y2: y + 15 }),
    s("text", { class: "break-text", x: x + 9, y: y - 15 }, `IMPOSSIBLE ${text}`),
  ];
}

/** Builds the SVG for a layout. `labels` is false for the small drawing on the overview. */
export function drawScene(layout, view, labels) {
  const scene = { arcs: [], threads: [], events: [], deliveries: [], tracks: [], updaters: [] };
  const byId = new Map(view.events.map((event) => [event.id, event]));
  drawArcs(layout, scene);
  drawThreads(layout, scene);
  drawTracks(layout, scene, labels);
  drawEvents(layout, scene, labels);
  drawDeliveries(layout, scene, labels, byId);
  const rails = [
    s("line", { class: "rail", x1: layout.left - 10, y1: layout.upperY, x2: layout.width - 10, y2: layout.upperY }),
    s("line", { class: "rail", x1: layout.left - 10, y1: layout.lowerY, x2: layout.width - 10, y2: layout.lowerY }),
  ];
  if (labels) {
    rails.push(s("text", { class: "rail-label", x: 8, y: layout.upperY + 4 }, "CREATED"), s("text", { class: "rail-label", x: 8, y: layout.lowerY + 4 }, "PROCESSED"));
  }
  const svg = s(
    "svg",
    { class: "history-svg", viewBox: `0 0 ${layout.width} ${layout.height}`, width: layout.width, height: layout.height, role: "img" },
    ...scene.arcs.map((item) => item.el),
    ...rails,
    ...scene.tracks.map((item) => item.el),
    ...scene.threads.map((item) => item.el),
    ...scene.events.map((item) => item.el),
    ...scene.deliveries.map((item) => item.el),
  );
  const place = (t) => scene.updaters.forEach((update) => update(t));
  place(0);
  return { svg, scene, place };
}

// Pure geometry for the causal history. No DOM, no clock: the same view gives the same layout.
// A view is what /api/histories/:id returns: events in creation order, deliveries in processing order.

export const DEFAULTS = Object.freeze({
  pitch: 64,
  left: 168,
  right: 40,
  arcArea: 124,
  threadGap: 132,
  trackGap: 72,
  row: 46,
  bottom: 28,
});

/** First slot of each event on a grid where every delivery of every earlier event takes a slot. */
function eventSlots(events) {
  const slots = new Map();
  let next = 0;
  for (const event of events) {
    slots.set(event.id, next);
    next += Math.max(1, event.deliveries.length);
  }
  return slots;
}

function slotX(slot, g) {
  return g.left + (slot + 0.5) * g.pitch;
}

/** Event ids, causes first, otherwise in creation order. A cycle falls back to creation order. */
export function validOrder(events, edges) {
  const causes = new Map(events.map((event) => [event.id, new Set()]));
  for (const edge of edges) {
    if (edge.kind === "observed" && causes.has(edge.to) && causes.has(edge.from)) causes.get(edge.to).add(edge.from);
  }
  const placed = new Set();
  const order = [];
  let remaining = events.map((event) => event.id);
  while (remaining.length > 0) {
    const ready = remaining.find((id) => [...causes.get(id)].every((cause) => placed.has(cause)));
    const next = ready ?? remaining[0];
    placed.add(next);
    order.push(next);
    remaining = remaining.filter((id) => id !== next);
  }
  return order;
}

/** The delivery that stands for an event in a valid history: the first acknowledged, else the first. */
function chosenDelivery(event, bySeq) {
  const own = event.deliveries.map((seq) => bySeq.get(seq)).filter((delivery) => delivery !== undefined);
  return (own.find((delivery) => delivery.acknowledged) ?? own[0])?.seq ?? null;
}

function shapeOf(event, x1, x2, pitch) {
  if (event.deliveries.length > 1) return "fork";
  return Math.abs(x2 - x1) < pitch / 4 ? "vertical" : "slant";
}

function buildEvents(view, g, validSlot) {
  const slots = eventSlots(view.events);
  return view.events.map((event, index) => ({
    id: event.id,
    type: event.type,
    index,
    x: slotX(slots.get(event.id), g),
    xValid: slotX(validSlot.get(event.id), g),
    deliveries: event.deliveries,
  }));
}

function buildDeliveries(view, g, validSlot, chosen) {
  const eventOf = new Map(view.events.map((event) => [event.id, event]));
  const broken = new Set(view.violations.map((violation) => violation.deliverySeq));
  return view.deliveries.map((delivery, index) => {
    const event = eventOf.get(delivery.eventId);
    const isChosen = chosen.get(delivery.eventId) === delivery.seq;
    return {
      seq: delivery.seq,
      index,
      eventId: delivery.eventId,
      x: slotX(index, g),
      xValid: isChosen ? slotX(validSlot.get(delivery.eventId), g) : null,
      repeat: event === undefined ? false : event.deliveries[0] !== delivery.seq,
      acknowledged: delivery.acknowledged,
      violated: broken.has(delivery.seq),
    };
  });
}

function buildThreads(events, deliveries, pitch) {
  const eventById = new Map(events.map((event) => [event.id, event]));
  return deliveries.flatMap((delivery) => {
    const event = eventById.get(delivery.eventId);
    if (event === undefined) return [];
    return [
      {
        eventId: event.id,
        seq: delivery.seq,
        x1: event.x,
        x2: delivery.x,
        x1Valid: event.xValid,
        x2Valid: delivery.xValid,
        shape: shapeOf(event, event.x, delivery.x, pitch),
        offset: Math.round((delivery.x - event.x) / pitch),
      },
    ];
  });
}

function buildArcs(view, events, g) {
  const eventById = new Map(events.map((event) => [event.id, event]));
  return view.edges.flatMap((edge) => {
    const from = eventById.get(edge.from);
    const to = eventById.get(edge.to);
    if (from === undefined || to === undefined) return [];
    const span = Math.abs(to.x - from.x);
    return [
      {
        from: edge.from,
        to: edge.to,
        kind: edge.kind,
        x1: from.x,
        x2: to.x,
        x1Valid: from.xValid,
        x2Valid: to.xValid,
        height: Math.min(g.arcArea - 20, 16 + span * 0.3),
      },
    ];
  });
}

function isImpossible(violation, entityKind, entityId, transition, seq) {
  const hit = violation.impossible;
  return (
    violation.deliverySeq === seq &&
    hit !== null &&
    hit.entityKind === entityKind &&
    hit.entityId === entityId &&
    hit.from === transition.from &&
    hit.to === transition.to
  );
}

/** One track per entity: labelled segments that change at the delivery responsible. */
function buildTracks(view, deliveries, g, width) {
  const xBySeq = new Map(deliveries.map((delivery) => [delivery.seq, delivery.x]));
  const tracks = new Map();
  for (const delivery of view.deliveries) {
    for (const transition of delivery.transitions) {
      const key = `${transition.entityKind}/${transition.entityId}`;
      const track = tracks.get(key) ?? { key, kind: transition.entityKind, id: transition.entityId, changes: [] };
      const broken = view.violations.find((violation) => isImpossible(violation, transition.entityKind, transition.entityId, transition, delivery.seq));
      track.changes.push({
        seq: delivery.seq,
        x: xBySeq.get(delivery.seq),
        from: transition.from,
        to: transition.to,
        invariantId: broken === undefined ? null : broken.invariantId,
      });
      tracks.set(key, track);
    }
  }
  return [...tracks.values()].map((track) => ({
    key: track.key,
    kind: track.kind,
    id: track.id,
    segments: segmentsOf(track.changes, g.left, width - g.right),
    breaks: track.changes.filter((change) => change.invariantId !== null),
  }));
}

function segmentsOf(changes, start, end) {
  const segments = [];
  const first = changes[0];
  if (first !== undefined && first.from !== null) segments.push({ x1: start, x2: first.x, state: first.from, seq: null });
  changes.forEach((change, index) => {
    const next = changes[index + 1];
    segments.push({ x1: change.x, x2: next === undefined ? end : next.x, state: change.to, seq: change.seq });
  });
  return segments;
}

/**
 * Lays out a history: two rails, the threads between them, arcs above and one track per entity below.
 * `x` is where things are in the history as it happened; `xValid` is where they would be in the
 * nearest valid history (events in creation order, causes first, each handled once).
 */
export function layoutHistory(view, options = {}) {
  const g = { ...DEFAULTS, ...options };
  const columns = Math.max(view.deliveries.length, view.events.length, 1);
  const width = g.left + columns * g.pitch + g.right;
  const order = validOrder(view.events, view.edges);
  const validSlot = new Map(order.map((id, slot) => [id, slot]));
  const bySeq = new Map(view.deliveries.map((delivery) => [delivery.seq, delivery]));
  const chosen = new Map(view.events.map((event) => [event.id, chosenDelivery(event, bySeq)]));
  const events = buildEvents(view, g, validSlot);
  const deliveries = buildDeliveries(view, g, validSlot, chosen);
  const upperY = g.arcArea + 16;
  const lowerY = upperY + g.threadGap;
  const tracks = buildTracks(view, deliveries, g, width).map((track, index) => ({ ...track, y: lowerY + g.trackGap + index * g.row }));
  return {
    pitch: g.pitch,
    left: g.left,
    width,
    height: lowerY + g.trackGap + Math.max(tracks.length, 1) * g.row + g.bottom,
    upperY,
    lowerY,
    events,
    deliveries,
    threads: buildThreads(events, deliveries, g.pitch),
    arcs: buildArcs(view, events, g),
    tracks,
    valid: { order, dropped: deliveries.filter((delivery) => delivery.xValid === null).map((delivery) => delivery.seq) },
  };
}

/** Ids of what is related to a selection: the event, its deliveries, its direct causes and effects. */
export function relatedTo(view, selection) {
  const eventId = selection.rail === "upper" ? view.events[selection.index]?.id : view.deliveries[selection.index]?.eventId;
  const events = new Set();
  const deliveries = new Set();
  if (eventId === undefined) return { eventId: null, events, deliveries };
  events.add(eventId);
  for (const edge of view.edges) {
    if (edge.from === eventId) events.add(edge.to);
    if (edge.to === eventId) events.add(edge.from);
  }
  for (const delivery of view.deliveries) {
    if (events.has(delivery.eventId)) deliveries.add(delivery.seq);
  }
  return { eventId, events, deliveries };
}

const STEPS = { ArrowLeft: -1, ArrowRight: 1 };

/** Where an arrow key takes a selection. Left and Right move along a rail, Up and Down change rail. */
export function moveSelection(view, selection, key) {
  const count = selection.rail === "upper" ? view.events.length : view.deliveries.length;
  if (key in STEPS) {
    const index = Math.min(Math.max(selection.index + STEPS[key], 0), Math.max(count - 1, 0));
    return { rail: selection.rail, index };
  }
  if (key === "ArrowDown" && selection.rail === "upper") {
    const seq = view.events[selection.index]?.deliveries[0];
    const index = view.deliveries.findIndex((delivery) => delivery.seq === seq);
    return index === -1 ? selection : { rail: "lower", index };
  }
  if (key === "ArrowUp" && selection.rail === "lower") {
    const id = view.deliveries[selection.index]?.eventId;
    const index = view.events.findIndex((event) => event.id === id);
    return index === -1 ? selection : { rail: "upper", index };
  }
  return selection;
}

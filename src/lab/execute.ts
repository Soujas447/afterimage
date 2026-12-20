import type {
  Delivery,
  DomainEvent,
  Effect,
  ExecutedHistory,
  Perturbation,
  Scenario,
  Snapshot,
  TargetAdapter,
  Transition,
  World,
} from "../model/types.ts";

/** Total deliveries allowed in one history. */
export const MAX_DELIVERIES = 200;
/** Attempts allowed for one event, the first delivery included. */
export const MAX_ATTEMPTS = 3;

/** Thrown when a history needs more than `MAX_DELIVERIES` deliveries. */
export class DeliveryCapError extends Error {
  constructor() {
    super(`delivery cap of ${MAX_DELIVERIES} exceeded`);
    this.name = "DeliveryCapError";
  }
}

/** One planned delivery. */
export interface ScheduledItem {
  readonly event: DomainEvent;
  readonly cause: Delivery["cause"];
  readonly attempt: number;
}

/** The delivery schedule before execution, with the events whose first handling crashes. */
export interface Plan {
  readonly items: readonly ScheduledItem[];
  readonly crashes: ReadonlySet<string>;
}

function nominalItems(scenario: Scenario, order: readonly string[] | undefined): ScheduledItem[] {
  const byId = new Map(scenario.events.map((event) => [event.id, event]));
  const ids = order ?? scenario.events.map((event) => event.id);
  if (ids.length !== byId.size || new Set(ids).size !== byId.size) {
    throw new Error("order must list every scenario event exactly once");
  }
  return ids.map((id) => {
    const event = byId.get(id);
    if (event === undefined) throw new Error(`order names unknown event ${id}`);
    return { event, cause: "nominal", attempt: 1 };
  });
}

function indexOfEvent(items: readonly ScheduledItem[], id: string): number {
  const index = items.findIndex((item) => item.event.id === id);
  if (index < 0) throw new Error(`perturbation names unknown event ${id}`);
  return index;
}

function moveItem(
  items: ScheduledItem[],
  from: number,
  to: number,
  cause: Delivery["cause"],
): void {
  const [item] = items.splice(from, 1);
  if (item !== undefined) items.splice(to, 0, { ...item, cause });
}

function applyPerturbation(items: ScheduledItem[], crashes: Set<string>, p: Perturbation): void {
  switch (p.type) {
    case "duplicate": {
      const copy = items[indexOfEvent(items, p.eventId)];
      const at = indexOfEvent(items, p.afterEventId);
      if (copy !== undefined) items.splice(at + 1, 0, { ...copy, cause: "duplicate" });
      break;
    }
    case "delay": {
      const from = indexOfEvent(items, p.eventId);
      const after = indexOfEvent(items, p.afterEventId);
      if (after > from) moveItem(items, from, after, "delay");
      break;
    }
    case "reorder": {
      const from = indexOfEvent(items, p.eventId);
      const before = indexOfEvent(items, p.beforeEventId);
      if (before < from) moveItem(items, from, before, "reorder");
      break;
    }
    case "crash-before-ack":
      indexOfEvent(items, p.eventId);
      crashes.add(p.eventId);
      break;
  }
}

/**
 * Turns an order and perturbations into a delivery schedule. A delay only moves an event later
 * and a reorder only moves it earlier; a perturbation that would move the other way changes
 * nothing.
 */
export function planSchedule(
  scenario: Scenario,
  perturbations: readonly Perturbation[],
  order?: readonly string[],
): Plan {
  const items = nominalItems(scenario, order);
  const crashes = new Set<string>();
  for (const perturbation of perturbations) applyPerturbation(items, crashes, perturbation);
  return { items, crashes };
}

function takeSnapshot(world: World): Snapshot {
  return structuredClone(world.snapshot());
}

function entityKey(kind: string, id: string): string {
  return JSON.stringify([kind, id]);
}

function transitionsBetween(
  before: Snapshot,
  after: Snapshot,
  eventId: string,
  seq: number,
): Transition[] {
  const prior = new Map(before.entities.map((e) => [entityKey(e.kind, e.id), e.state]));
  const transitions: Transition[] = [];
  for (const entity of after.entities) {
    const from = prior.get(entityKey(entity.kind, entity.id)) ?? null;
    if (from === entity.state) continue;
    transitions.push({
      entityKind: entity.kind,
      entityId: entity.id,
      from,
      to: entity.state,
      eventId,
      seq,
    });
  }
  return transitions;
}

function effectKey(effect: Effect): string {
  return JSON.stringify([effect.kind, effect.key, effect.eventId]);
}

function newEffects(before: Snapshot, after: Snapshot): Effect[] {
  const remaining = new Map<string, number>();
  for (const effect of before.effects) {
    remaining.set(effectKey(effect), (remaining.get(effectKey(effect)) ?? 0) + 1);
  }
  const fresh: Effect[] = [];
  for (const effect of after.effects) {
    const left = remaining.get(effectKey(effect)) ?? 0;
    if (left > 0) remaining.set(effectKey(effect), left - 1);
    else fresh.push(effect);
  }
  return fresh;
}

interface Attempt {
  readonly emitted: readonly DomainEvent[];
  readonly error?: string;
}

async function attemptDelivery(world: World, event: DomainEvent): Promise<Attempt> {
  try {
    return { emitted: await world.deliver(event) };
  } catch (thrown) {
    return { emitted: [], error: thrown instanceof Error ? thrown.message : String(thrown) };
  }
}

const LOST_ACK = "acknowledgement lost (crash-before-ack)";

/** Mutable state of one execution. */
interface Run {
  readonly world: World;
  readonly queue: ScheduledItem[];
  readonly known: Set<string>;
  readonly crashes: Set<string>;
  readonly deliveries: Delivery[];
  cursor: number;
  snapshot: Snapshot;
}

function schedulingAfter(run: Run, item: ScheduledItem, attempt: Attempt, crashed: boolean): void {
  if (attempt.error === undefined && !crashed) {
    const fresh = attempt.emitted.filter((event) => !run.known.has(event.id));
    for (const event of fresh) run.known.add(event.id);
    run.queue.splice(
      run.cursor + 1,
      0,
      ...fresh.map((event): ScheduledItem => ({ event, cause: "nominal", attempt: 1 })),
    );
    return;
  }
  if (item.attempt >= MAX_ATTEMPTS) return;
  const retry: ScheduledItem = {
    event: item.event,
    cause: "redelivery",
    attempt: item.attempt + 1,
  };
  if (crashed) run.queue.splice(run.cursor + 1, 0, retry);
  else run.queue.push(retry);
}

async function step(run: Run, item: ScheduledItem): Promise<void> {
  if (run.deliveries.length >= MAX_DELIVERIES) throw new DeliveryCapError();
  const seq = run.deliveries.length;
  const attempt = await attemptDelivery(run.world, item.event);
  const after = takeSnapshot(run.world);
  const crashed = attempt.error === undefined && run.crashes.delete(item.event.id);
  const error = crashed ? LOST_ACK : attempt.error;
  run.deliveries.push({
    seq,
    event: item.event,
    attempt: item.attempt,
    cause: item.cause,
    acknowledged: error === undefined,
    ...(error === undefined ? {} : { error }),
    transitions: transitionsBetween(run.snapshot, after, item.event.id, seq),
    effects: newEffects(run.snapshot, after),
  });
  run.snapshot = after;
  schedulingAfter(run, item, attempt, crashed);
}

/**
 * Runs a scenario in a fresh world. Events the world emits are queued after the current
 * position unless the schedule already holds that id. An event that throws is redelivered at the
 * end, up to three attempts. Throws `DeliveryCapError` past 200 deliveries.
 */
export async function executeHistory(
  adapter: TargetAdapter,
  scenario: Scenario,
  perturbations: readonly Perturbation[],
  order?: readonly string[],
): Promise<ExecutedHistory> {
  const plan = planSchedule(scenario, perturbations, order);
  const world = adapter.createWorld();
  const run: Run = {
    world,
    queue: [...plan.items],
    known: new Set(plan.items.map((item) => item.event.id)),
    crashes: new Set(plan.crashes),
    deliveries: [],
    cursor: 0,
    snapshot: takeSnapshot(world),
  };
  for (; run.cursor < run.queue.length; run.cursor++) {
    const item = run.queue[run.cursor];
    if (item !== undefined) await step(run, item);
  }
  return {
    scenarioId: scenario.id,
    perturbations: [...perturbations],
    deliveries: run.deliveries,
    final: run.snapshot,
  };
}

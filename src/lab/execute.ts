import { isSimulatedCrash } from "../model/types.ts";
import type {
  DeliverOptions,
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

/** Thrown when a history would deliver an emitted event before the handler that emits it ran. */
export class ImpossibleHistoryError extends Error {
  constructor(eventId: string, emitterId: string) {
    super(`event ${eventId} cannot be delivered before ${emitterId} emits it`);
    this.name = "ImpossibleHistoryError";
  }
}

/** Thrown when the world did not honour a crash it was asked to simulate. */
export class UnsupportedPerturbationError extends Error {
  constructor(eventId: string, effectIndex: number) {
    super(`the world did not crash ${eventId} after effect ${effectIndex}`);
    this.name = "UnsupportedPerturbationError";
  }
}

/** Why a candidate cannot be run: its history is impossible, or the world cannot simulate it. */
export type SkipReason = "impossible" | "unsupported";

/** The reason an error means "skip this candidate", or null for any other error. */
export function skipReason(error: unknown): SkipReason | null {
  if (error instanceof ImpossibleHistoryError) return "impossible";
  return error instanceof UnsupportedPerturbationError ? "unsupported" : null;
}

/** One planned delivery. */
export interface ScheduledItem {
  readonly event: DomainEvent;
  readonly cause: Delivery["cause"];
  readonly attempt: number;
}

/**
 * The delivery schedule before execution, with the events whose first handling loses its
 * acknowledgement and those whose first handling stops after some number of effects.
 */
export interface Plan {
  readonly items: readonly ScheduledItem[];
  readonly crashes: ReadonlySet<string>;
  readonly crashAfter: ReadonlyMap<string, number>;
}

/** Which events fail on their first handling. */
interface Faults {
  readonly crashes: Set<string>;
  readonly crashAfter: Map<string, number>;
}

/** True when `order` names every event of the scenario exactly once, as a delivery order must. */
export function listsEveryEvent(scenario: Scenario, order: readonly string[]): boolean {
  const ids = new Set(scenario.events.map((event) => event.id));
  return order.length === ids.size && new Set(order).size === ids.size && order.every((id) => ids.has(id));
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

function applyPerturbation(items: ScheduledItem[], faults: Faults, p: Perturbation): void {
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
      faults.crashes.add(p.eventId);
      break;
    case "crash-after-effect":
      indexOfEvent(items, p.eventId);
      faults.crashAfter.set(p.eventId, p.effectIndex);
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
  const faults: Faults = { crashes: new Set(), crashAfter: new Map() };
  for (const perturbation of perturbations) applyPerturbation(items, faults, perturbation);
  return { items, crashes: faults.crashes, crashAfter: faults.crashAfter };
}

/** Emitted event id -> id of the event whose handler emitted it. */
export type Emitters = ReadonlyMap<string, string>;

/**
 * The scenario events a history shows handlers emitting: each one with the first event whose
 * acknowledged delivery emitted it.
 */
export function emittersOf(scenario: Scenario, history: ExecutedHistory): Emitters {
  const inScenario = new Set(scenario.events.map((event) => event.id));
  const emitters = new Map<string, string>();
  for (const delivery of history.deliveries) {
    for (const id of delivery.emitted ?? []) {
      if (inScenario.has(id) && !emitters.has(id)) emitters.set(id, delivery.event.id);
    }
  }
  return emitters;
}

/**
 * Throws `ImpossibleHistoryError` when an emitted event is scheduled to arrive before the event
 * that emits it. A later copy of it is fine, as is an external event overtaking its cause.
 */
function assertPossible(plan: Plan, emitters: Emitters): void {
  const first = new Map<string, number>();
  plan.items.forEach((item, index) => {
    if (!first.has(item.event.id)) first.set(item.event.id, index);
  });
  for (const [emitted, emitter] of emitters) {
    const at = first.get(emitted);
    const emitterAt = first.get(emitter);
    if (at !== undefined && emitterAt !== undefined && at < emitterAt) {
      throw new ImpossibleHistoryError(emitted, emitter);
    }
  }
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
  /** The world stopped the handler part way, as it was asked to. */
  readonly simulated?: boolean;
}

async function attemptDelivery(
  world: World,
  event: DomainEvent,
  options?: DeliverOptions,
): Promise<Attempt> {
  try {
    return { emitted: await (options === undefined ? world.deliver(event) : world.deliver(event, options)) };
  } catch (thrown) {
    return {
      emitted: [],
      error: thrown instanceof Error ? thrown.message : String(thrown),
      simulated: isSimulatedCrash(thrown),
    };
  }
}

const LOST_ACK = "acknowledgement lost (crash-before-ack)";

/** What `executeHistory` needs besides the schedule. */
export interface ExecuteOptions {
  /** Which scenario events handlers emit. Without it every scheduled event is delivered. */
  readonly emitters?: Emitters;
}

/** Mutable state of one execution. */
interface Run {
  readonly world: World;
  readonly queue: ScheduledItem[];
  readonly known: Set<string>;
  readonly crashes: Set<string>;
  readonly crashAfter: Map<string, number>;
  readonly emitters: Emitters;
  /** Events a handler has emitted, in an acknowledged delivery. */
  readonly emitted: Set<string>;
  /** Scheduled events passed over because no handler had emitted them by then. */
  readonly skipped: Set<string>;
  readonly deliveries: Delivery[];
  cursor: number;
  snapshot: Snapshot;
}

/** An event some handler emits cannot be delivered until a handler has done so. */
function awaitsEmission(run: Run, item: ScheduledItem): boolean {
  return run.emitters.has(item.event.id) && !run.emitted.has(item.event.id);
}

/** Queues what a handler emitted: new events, and scheduled ones that were passed over. */
function queueEmitted(run: Run, emitted: readonly DomainEvent[]): void {
  const fresh = emitted.filter((event) => !run.known.has(event.id) || run.skipped.has(event.id));
  for (const event of emitted) run.emitted.add(event.id);
  for (const event of fresh) {
    run.known.add(event.id);
    run.skipped.delete(event.id);
  }
  run.queue.splice(
    run.cursor + 1,
    0,
    ...fresh.map((event): ScheduledItem => ({ event, cause: "nominal", attempt: 1 })),
  );
}

function schedulingAfter(run: Run, item: ScheduledItem, attempt: Attempt, crashed: boolean): void {
  if (attempt.error === undefined && !crashed) {
    queueEmitted(run, attempt.emitted);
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

/**
 * Hands the event to the world. The first handling of an event that must stop after some effects
 * asks the world to; a world that does not stop makes the whole history unsupported.
 */
async function deliverItem(run: Run, item: ScheduledItem): Promise<Attempt> {
  const id = item.event.id;
  const effectIndex = run.crashAfter.get(id);
  run.crashAfter.delete(id);
  if (effectIndex === undefined) return attemptDelivery(run.world, item.event);
  const attempt = await attemptDelivery(run.world, item.event, { crashAfterEffect: effectIndex });
  if (attempt.simulated !== true) throw new UnsupportedPerturbationError(id, effectIndex);
  return attempt;
}

async function step(run: Run, item: ScheduledItem): Promise<void> {
  if (run.deliveries.length >= MAX_DELIVERIES) throw new DeliveryCapError();
  const seq = run.deliveries.length;
  const attempt = await deliverItem(run, item);
  const after = takeSnapshot(run.world);
  const lostAck = attempt.error === undefined && run.crashes.delete(item.event.id);
  const crashed = lostAck || attempt.simulated === true;
  const error = lostAck ? LOST_ACK : attempt.error;
  run.deliveries.push({
    seq,
    event: item.event,
    attempt: item.attempt,
    cause: item.cause,
    acknowledged: error === undefined,
    ...(error === undefined ? { emitted: attempt.emitted.map((event) => event.id) } : { error }),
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
 *
 * With `emitters` (see `emittersOf`) an event a handler emits is delivered only after a handler
 * has emitted it: a schedule that puts it earlier throws `ImpossibleHistoryError`, and one whose
 * handler never emits it leaves it undelivered. A crash the world does not simulate throws
 * `UnsupportedPerturbationError`.
 */
export async function executeHistory(
  adapter: TargetAdapter,
  scenario: Scenario,
  perturbations: readonly Perturbation[],
  order?: readonly string[],
  options: ExecuteOptions = {},
): Promise<ExecutedHistory> {
  const plan = planSchedule(scenario, perturbations, order);
  const emitters = options.emitters ?? new Map<string, string>();
  assertPossible(plan, emitters);
  const world = adapter.createWorld();
  const run: Run = {
    world,
    queue: [...plan.items],
    known: new Set(plan.items.map((item) => item.event.id)),
    crashes: new Set(plan.crashes),
    crashAfter: new Map(plan.crashAfter),
    emitters,
    emitted: new Set(),
    skipped: new Set(),
    deliveries: [],
    cursor: 0,
    snapshot: takeSnapshot(world),
  };
  for (; run.cursor < run.queue.length; run.cursor++) {
    const item = run.queue[run.cursor];
    if (item === undefined) continue;
    if (awaitsEmission(run, item)) run.skipped.add(item.event.id);
    else await step(run, item);
  }
  return {
    scenarioId: scenario.id,
    perturbations: [...perturbations],
    deliveries: run.deliveries,
    final: run.snapshot,
  };
}

/** A tiny target whose handlers emit events and perform outside effects. Not used outside tests. */
import { SimulatedCrash } from "../model/types.ts";
import type {
  DeliverOptions,
  DomainEvent,
  Effect,
  Invariant,
  Scenario,
  TargetAdapter,
  World,
} from "../model/types.ts";
import { event } from "./fixtures.ts";

/** What a chain handler can see and do. */
export interface Ctx {
  state(): string | undefined;
  set(state: string): void;
  /** Records an outside effect; the world may stop the handler right after it. */
  effect(kind: string, key: string): void;
}

export type ChainHandler = (ctx: Ctx) => readonly DomainEvent[];

/** One `order o-1` entity and a list of effects. Honours `crashAfterEffect` only if asked to. */
export function chainWorld(handlers: Readonly<Record<string, ChainHandler>>, honourCrash: boolean): World {
  let state: string | undefined;
  const effects: Effect[] = [];
  return {
    deliver: async (incoming: DomainEvent, options?: DeliverOptions) => {
      let left = honourCrash ? options?.crashAfterEffect : undefined;
      const ctx: Ctx = {
        state: () => state,
        set: (next) => {
          state = next;
        },
        effect: (kind, key) => {
          effects.push({ kind, key, eventId: incoming.id });
          left = left === undefined ? undefined : left - 1;
          if (left === 0) throw new SimulatedCrash();
        },
      };
      return handlers[incoming.type]?.(ctx) ?? [];
    },
    snapshot: () => ({
      entities: state === undefined ? [] : [{ kind: "order", id: "o-1", state, fields: {} }],
      effects: effects.map((effect) => ({ ...effect })),
    }),
  };
}

export const started = event("s", "Started");
/** Emitted by the `Started` handler. */
export const paid = event("p", "Paid", ["s"]);
export const noted = event("n", "Noted", ["s"]);
export const extra = event("x", "Noted", ["s"]);
export const funded = event("f", "Funded");

export const chain: Scenario = { id: "chain", title: "Start, pay, note", events: [started, paid, noted] };
export const longChain: Scenario = {
  id: "long-chain",
  title: "Start, pay, note twice",
  events: [started, paid, noted, extra],
};
/** `Started` emits `Paid` only once the order is funded. */
export const fundedChain: Scenario = {
  id: "funded-chain",
  title: "Fund, start, pay",
  events: [funded, started, paid],
};

const markPaid: ChainHandler = (ctx) => {
  ctx.set("paid");
  return [];
};

const ignore: ChainHandler = () => [];

/** Saves first, so a repeat does nothing, and emits only on the first handling. */
const saveThenCharge: ChainHandler = (ctx) => {
  if (ctx.state() !== undefined) return [];
  ctx.set("placed");
  ctx.effect("charge", "o-1");
  return [paid];
};

/** Charges before saving, so a crash between the two charges again. */
const chargeThenSave: ChainHandler = (ctx) => {
  if (ctx.state() === undefined) {
    ctx.effect("charge", "o-1");
    ctx.set("placed");
  }
  return [paid];
};

const startWhenFunded: ChainHandler = (ctx) => {
  const emits = ctx.state() === "funded";
  ctx.set("placed");
  return emits ? [paid] : [];
};

export const lossyHandlers: Readonly<Record<string, ChainHandler>> = {
  Started: saveThenCharge,
  Paid: markPaid,
  Noted: ignore,
};

export const crashSensitiveHandlers: Readonly<Record<string, ChainHandler>> = {
  Started: chargeThenSave,
  Paid: markPaid,
  Noted: ignore,
};

export const fundedHandlers: Readonly<Record<string, ChainHandler>> = {
  Funded: (ctx) => {
    ctx.set("funded");
    return [];
  },
  Started: startWhenFunded,
  Paid: markPaid,
};

export function chainAdapter(
  handlers: Readonly<Record<string, ChainHandler>>,
  scenarios: readonly Scenario[],
  invariants: readonly Invariant[] = [],
  honourCrash = true,
): TargetAdapter {
  return {
    name: "chain",
    createWorld: () => chainWorld(handlers, honourCrash),
    scenarios,
    statedInvariants: invariants,
  };
}

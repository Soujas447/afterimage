import { createMarket } from "./app.ts";
import type { Market } from "./app.ts";
import type { EventMap, EventType, MarketEvent } from "./bus.ts";
import type { OutsideCall } from "./gateways.ts";

/** A market under test, with every outside call it made. */
export interface TestMarket extends Market {
  readonly calls: readonly OutsideCall[];
  /** When set, runs after each outside call is recorded. Throw from it to stop a handler part way. */
  afterCall?: () => void;
}

export function startApp(): TestMarket {
  const calls: OutsideCall[] = [];
  const app: TestMarket = {
    ...createMarket((call) => {
      calls.push(call);
      app.afterCall?.();
    }),
    calls,
  };
  return app;
}

/** Delivers one event and then everything it leads to. Pass the same `id` to deliver an event again. */
export function send<K extends EventType>(app: Market, type: K, payload: EventMap[K], id: string = type): void {
  const waiting: MarketEvent[] = [
    { id, type, source: "test", correlationId: id, causationIds: [], occurredAt: 0, payload: { ...payload } },
  ];
  for (let event = waiting.shift(); event !== undefined; event = waiting.shift()) {
    waiting.push(...app.bus.dispatch(event));
  }
}

/** How many calls of one kind were made. */
export function callsTo(app: TestMarket, kind: string): number {
  return app.calls.filter((call) => call.kind === kind).length;
}

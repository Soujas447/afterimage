import type { Bus } from "./bus.ts";
import type { Gateways } from "./gateways.ts";
import type { Store } from "./store.ts";

export type Deps = {
  readonly bus: Bus;
  readonly store: Store;
  readonly gateways: Gateways;
};

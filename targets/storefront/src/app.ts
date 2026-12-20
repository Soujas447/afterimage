import { createBus } from "./bus.ts";
import type { Bus } from "./bus.ts";
import { createGateways } from "./gateways.ts";
import type { Gateways } from "./gateways.ts";
import { registerOrderHandlers } from "./handlers/orders.ts";
import { registerPaymentHandlers } from "./handlers/payments.ts";
import { registerRefundHandlers } from "./handlers/refunds.ts";
import { registerShipmentHandlers } from "./handlers/shipments.ts";
import { registerSubscriptionHandlers } from "./handlers/subscriptions.ts";
import { createStore } from "./store.ts";
import type { Store } from "./store.ts";

export type App = {
  readonly bus: Bus;
  readonly store: Store;
  readonly gateways: Gateways;
};

export function createApp(): App {
  const app: App = { bus: createBus(), store: createStore(), gateways: createGateways() };
  registerOrderHandlers(app);
  registerPaymentHandlers(app);
  registerShipmentHandlers(app);
  registerRefundHandlers(app);
  registerSubscriptionHandlers(app);
  return app;
}

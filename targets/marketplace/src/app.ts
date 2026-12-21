import { MarketBus } from "./bus.ts";
import { createGateways } from "./gateways.ts";
import type { Gateways, OutsideCall } from "./gateways.ts";
import { registerAuctions } from "./handlers/auctions.ts";
import { registerBookings } from "./handlers/bookings.ts";
import { registerDisputes } from "./handlers/disputes.ts";
import { registerGiftCards } from "./handlers/giftCards.ts";
import { registerInvoices } from "./handlers/invoices.ts";
import { registerParcels } from "./handlers/parcels.ts";
import { registerPayouts } from "./handlers/payouts.ts";
import { registerReturns } from "./handlers/returns.ts";
import { registerRewards } from "./handlers/rewards.ts";
import { registerVerifications } from "./handlers/verifications.ts";
import { MarketStore } from "./store.ts";

export interface Market {
  readonly bus: MarketBus;
  readonly store: MarketStore;
  readonly gateways: Gateways;
}

const DOMAINS = [
  registerAuctions, registerBookings, registerDisputes, registerGiftCards, registerInvoices,
  registerParcels, registerPayouts, registerReturns, registerRewards, registerVerifications,
];

export function createMarket(onCall: (call: OutsideCall) => void): Market {
  const market = { bus: new MarketBus(), store: new MarketStore(), gateways: createGateways(onCall) };
  for (const register of DOMAINS) register(market);
  return market;
}

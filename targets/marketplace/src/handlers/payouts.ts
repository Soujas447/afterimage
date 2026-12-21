import type { Market } from "../app.ts";
import { TERMINAL_PAYOUT_STATES } from "../domain.ts";

export function registerPayouts({ bus, store, gateways }: Market): void {
  bus.on("payout.requested", ({ payload }) => {
    if (store.payouts.get(payload.payoutId)) return;
    store.payouts.save({ id: payload.payoutId, amount: payload.amount, status: "requested" });
  });

  bus.on("payout.approved", ({ payload }) => {
    const payout = store.payouts.get(payload.payoutId);
    if (payout?.status !== "requested") return;
    payout.status = "sent";
    store.payouts.save(payout);
    gateways.bank.transfer(payout.id, payout.amount);
  });

  bus.on("payout.settled", ({ payload }) => {
    const payout = store.payouts.get(payload.payoutId);
    if (!payout || TERMINAL_PAYOUT_STATES.includes(payout.status)) return;
    payout.status = "settled";
    store.payouts.save(payout);
  });
}

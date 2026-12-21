import type { Market } from "../app.ts";
import { TERMINAL_DISPUTE_STATES } from "../domain.ts";

export function registerDisputes({ bus, store }: Market): void {
  bus.on("dispute.opened", ({ payload }) => {
    if (store.disputes.get(payload.disputeId)) return;
    store.disputes.save({ id: payload.disputeId, outcome: "", status: "open" });
  });

  bus.on("dispute.evidence-added", ({ payload }) => {
    const dispute = store.disputes.get(payload.disputeId);
    if (!dispute || TERMINAL_DISPUTE_STATES.includes(dispute.status)) return;
    dispute.status = "under-review";
    store.disputes.save(dispute);
  });

  bus.on("dispute.resolved", ({ payload }) => {
    const dispute = store.disputes.get(payload.disputeId);
    if (!dispute || TERMINAL_DISPUTE_STATES.includes(dispute.status)) return;
    dispute.status = "resolved";
    dispute.outcome = payload.outcome;
    store.disputes.save(dispute);
  });
}

import type { Market } from "../app.ts";
import { TERMINAL_VERIFICATION_STATES } from "../domain.ts";

export function registerVerifications({ bus, store }: Market): void {
  bus.on("verification.started", ({ payload }) => {
    if (store.verifications.get(payload.verificationId)) return;
    store.verifications.save({ id: payload.verificationId, status: "pending" });
  });

  bus.on("verification.approved", ({ payload }) => {
    const verification = store.verifications.get(payload.verificationId);
    if (!verification || TERMINAL_VERIFICATION_STATES.includes(verification.status)) return;
    verification.status = "approved";
    store.verifications.save(verification);
  });

  bus.on("verification.timed-out", ({ payload }) => {
    const verification = store.verifications.get(payload.verificationId);
    if (!verification || TERMINAL_VERIFICATION_STATES.includes(verification.status)) return;
    verification.status = "expired";
    store.verifications.save(verification);
  });
}

import { TERMINAL_REFUND_STATES } from "../domain.ts";
import type { Refund } from "../domain.ts";
import type { Deps } from "../deps.ts";

export function registerRefundHandlers({ bus, store, gateways }: Deps): void {
  bus.on("refund.requested", (event) => {
    const { refundId, orderId, amount } = event.payload;
    const existing = store.refunds.get(refundId);
    if (existing && TERMINAL_REFUND_STATES.includes(existing.status)) return;
    const refund: Refund = existing ?? {
      id: refundId,
      orderId,
      amount,
      status: "requested",
    };
    const refundAlreadySent = store.refunds.all().some((saved) => saved.orderId === orderId);
    if (!refundAlreadySent && store.payments.get(orderId)?.status !== "refunded") {
      gateways.payments.refund(orderId, amount);
    }
    store.refunds.save(refund);
    bus.publish("refund.completed", { refundId, orderId }, event);
  });

  bus.on("refund.completed", (event) => {
    const refund = store.refunds.get(event.payload.refundId);
    if (!refund || TERMINAL_REFUND_STATES.includes(refund.status)) return;
    refund.status = "completed";
    store.refunds.save(refund);
    const payment = store.payments.get(refund.orderId);
    if (payment) {
      payment.status = "refunded";
      store.payments.save(payment);
    }
    gateways.mail.send(refund.orderId, "refund-confirmation");
  });
}

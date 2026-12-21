import { TERMINAL_ORDER_STATES } from "../domain.ts";
import type { Deps } from "../deps.ts";

export function registerPaymentHandlers({ bus, store }: Deps): void {
  bus.on("payment.captured", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (!order || TERMINAL_ORDER_STATES.includes(order.status)) return;
    order.status = "paid";
    store.orders.save(order);
    bus.publish("shipment.requested", { orderId: order.id }, event);
  });
}

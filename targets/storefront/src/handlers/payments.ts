import type { Deps } from "../deps.ts";

export function registerPaymentHandlers({ bus, store }: Deps): void {
  bus.on("payment.captured", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (!order || order.status !== "pending") return;
    order.status = "paid";
    store.orders.save(order);
    bus.publish("shipment.requested", { orderId: order.id }, event);
  });
}

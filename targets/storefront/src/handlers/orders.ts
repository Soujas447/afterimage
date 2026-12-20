import { TERMINAL_ORDER_STATES } from "../domain.ts";
import type { Order } from "../domain.ts";
import type { Deps } from "../deps.ts";

export function registerOrderHandlers({ bus, store, gateways }: Deps): void {
  bus.on("order.created", (event) => {
    const { orderId, customerId, amount } = event.payload;
    if (store.orders.get(orderId)) return;
    const order: Order = { id: orderId, customerId, amount, status: "pending" };
    store.orders.save(order);
    gateways.payments.charge(orderId, amount);
    store.payments.save({ id: orderId, orderId, amount, status: "captured" });
    gateways.mail.send(orderId, "order-confirmation");
    bus.publish("payment.captured", { orderId }, event);
  });

  bus.on("order.cancelled", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (!order || TERMINAL_ORDER_STATES.includes(order.status)) return;
    order.status = "cancelled";
    store.orders.save(order);
    gateways.mail.send(order.id, "order-cancelled");
  });
}

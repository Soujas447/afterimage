import { shipmentIdFor } from "../domain.ts";
import type { Deps } from "../deps.ts";

export function registerShipmentHandlers({ bus, store, gateways }: Deps): void {
  bus.on("shipment.requested", (event) => {
    const { orderId } = event.payload;
    const shipmentId = shipmentIdFor(orderId);
    if (store.shipments.get(shipmentId)?.status === "booked") return;
    const carrierRef = gateways.courier.book(orderId);
    store.shipments.save({ id: shipmentId, orderId, carrierRef, status: "booked" });
    const order = store.orders.get(orderId);
    if (order?.status === "paid") {
      order.status = "shipped";
      store.orders.save(order);
    }
  });

  bus.on("shipment.delivered", (event) => {
    const { orderId } = event.payload;
    const shipment = store.shipments.get(shipmentIdFor(orderId));
    if (!shipment || shipment.status !== "booked") return;
    shipment.status = "delivered";
    store.shipments.save(shipment);
    const order = store.orders.get(orderId);
    if (order?.status !== "shipped") return;
    order.status = "delivered";
    store.orders.save(order);
    gateways.mail.send(orderId, "order-delivered");
  });
}

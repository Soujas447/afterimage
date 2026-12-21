import type { Market } from "../app.ts";

export function registerReturns({ bus, store, gateways }: Market): void {
  bus.on("return.requested", ({ payload }) => {
    if (store.itemReturns.get(payload.returnId)) return;
    gateways.carrier.buyLabel(payload.returnId);
    store.itemReturns.save({ id: payload.returnId, amount: payload.amount, status: "requested" });
  });

  /** The parcel came back: refund the buyer. */
  bus.on("return.received", ({ payload }) => {
    const itemReturn = store.itemReturns.get(payload.returnId);
    if (!itemReturn || itemReturn.status === "received") return;
    const shouldRefund = itemReturn.status === "requested";
    itemReturn.status = "received";
    store.itemReturns.save(itemReturn);
    if (shouldRefund) gateways.card.refund(itemReturn.id, itemReturn.amount);
  });

  /** Support lets the buyer keep the item: refund without waiting for the parcel. */
  bus.on("return.waived", ({ payload }) => {
    const itemReturn = store.itemReturns.get(payload.returnId);
    if (itemReturn?.status !== "requested") return;
    itemReturn.status = "waived";
    store.itemReturns.save(itemReturn);
    gateways.card.refund(itemReturn.id, itemReturn.amount);
  });
}

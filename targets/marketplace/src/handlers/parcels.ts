import type { Market } from "../app.ts";
import { TERMINAL_PARCEL_STATES } from "../domain.ts";

export function registerParcels({ bus, store }: Market): void {
  bus.on("parcel.dispatched", ({ payload }) => {
    if (store.parcels.get(payload.parcelId)) return;
    store.parcels.save({ id: payload.parcelId, depot: "origin", status: "dispatched" });
  });

  bus.on("parcel.scanned", ({ payload }) => {
    const parcel = store.parcels.get(payload.parcelId);
    if (!parcel || TERMINAL_PARCEL_STATES.includes(parcel.status)) return;
    parcel.status = "in-transit";
    parcel.depot = payload.depot;
    store.parcels.save(parcel);
  });

  bus.on("parcel.delivered", ({ payload }) => {
    const parcel = store.parcels.get(payload.parcelId);
    if (!parcel || TERMINAL_PARCEL_STATES.includes(parcel.status)) return;
    parcel.status = "delivered";
    store.parcels.save(parcel);
  });
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a scan cannot change a delivered parcel", () => {
  const app = startApp();
  send(app, "parcel.dispatched", { parcelId: "x-1" });
  send(app, "parcel.delivered", { parcelId: "x-1" });

  send(app, "parcel.scanned", { parcelId: "x-1", depot: "north" });

  assert.equal(app.store.parcels.get("x-1")?.status, "delivered");
  assert.equal(app.store.parcels.get("x-1")?.depot, "origin");
});

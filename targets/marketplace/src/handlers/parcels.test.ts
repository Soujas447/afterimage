import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a scan cannot move a delivered parcel back into transit", () => {
  const app = startApp();
  send(app, "parcel.dispatched", { parcelId: "x-1" });
  send(app, "parcel.delivered", { parcelId: "x-1" });

  send(app, "parcel.scanned", { parcelId: "x-1", depot: "north" });

  assert.deepEqual(app.store.parcels.get("x-1"), {
    id: "x-1",
    depot: "origin",
    status: "delivered",
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a waived return is not refunded again when the parcel is received", () => {
  const app = startApp();
  send(app, "return.requested", { returnId: "r-1", amount: 70 });
  send(app, "return.waived", { returnId: "r-1" });
  send(app, "return.received", { returnId: "r-1" });

  assert.equal(callsTo(app, "card.refund"), 1);
  assert.equal(app.store.itemReturns.get("r-1")?.status, "waived");
});

test("a received return cannot be waived afterward", () => {
  const app = startApp();
  send(app, "return.requested", { returnId: "r-2", amount: 70 });
  send(app, "return.received", { returnId: "r-2" });
  send(app, "return.waived", { returnId: "r-2" });

  assert.equal(callsTo(app, "card.refund"), 1);
  assert.equal(app.store.itemReturns.get("r-2")?.status, "received");
});

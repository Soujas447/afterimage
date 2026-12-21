import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("receiving a waived return does not refund it a second time", () => {
  const app = startApp();
  send(app, "return.requested", { returnId: "r-1", amount: 70 });
  send(app, "return.waived", { returnId: "r-1" });
  send(app, "return.received", { returnId: "r-1" });
  assert.equal(callsTo(app, "card.refund"), 1);
  assert.equal(app.store.itemReturns.get("r-1")?.status, "received");
});

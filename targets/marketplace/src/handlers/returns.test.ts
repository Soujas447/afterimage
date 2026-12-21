import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a redelivered return request does not buy a second shipping label after a crash", () => {
  const app = startApp();
  app.afterCall = () => {
    app.afterCall = undefined;
    throw new Error("simulated crash after carrier call");
  };

  assert.throws(() => send(app, "return.requested", { returnId: "r-1", amount: 70 }, "return-request-1"), /simulated crash/);
  send(app, "return.requested", { returnId: "r-1", amount: 70 }, "return-request-1");

  assert.equal(callsTo(app, "carrier.buyLabel"), 1);
  assert.equal(app.store.itemReturns.get("r-1")?.status, "requested");
});

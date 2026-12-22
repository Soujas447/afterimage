import assert from "node:assert/strict";
import { test } from "node:test";
import { callsTo, send, startApp } from "../testing.ts";

test("a redelivered return request does not buy a second shipping label after a crash", () => {
  const app = startApp();
  app.afterCall = () => { throw new Error("simulated crash after label purchase"); };

  assert.throws(() => send(app, "return.requested", { returnId: "r-1", amount: 70 }, "request-1"), /simulated crash/);
  app.afterCall = undefined;
  send(app, "return.requested", { returnId: "r-1", amount: 70 }, "request-1");

  assert.equal(callsTo(app, "carrier.buyLabel"), 1);
  assert.equal(app.store.itemReturns.get("r-1")?.status, "requested");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a reminder cannot change a terminal invoice", () => {
  const app = startApp();
  send(app, "invoice.issued", { invoiceId: "i-1", amount: 500 });
  send(app, "invoice.paid", { invoiceId: "i-1" });
  send(app, "invoice.reminder-due", { invoiceId: "i-1" });
  assert.equal(app.store.invoices.get("i-1")?.status, "paid");

  send(app, "invoice.issued", { invoiceId: "i-2", amount: 500 });
  send(app, "invoice.voided", { invoiceId: "i-2" });
  send(app, "invoice.reminder-due", { invoiceId: "i-2" });
  assert.equal(app.store.invoices.get("i-2")?.status, "void");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("invoice reminders do not change terminal invoice states", () => {
  const app = startApp();
  for (const status of ["paid", "void"] as const) {
    const invoiceId = `i-${status}`;
    send(app, "invoice.issued", { invoiceId, amount: 500 });
    if (status === "paid") send(app, "invoice.paid", { invoiceId });
    else send(app, "invoice.voided", { invoiceId });

    send(app, "invoice.reminder-due", { invoiceId });
    assert.equal(app.store.invoices.get(invoiceId)?.status, status);
  }
});

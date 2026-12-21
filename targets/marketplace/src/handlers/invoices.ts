import type { Market } from "../app.ts";
import { TERMINAL_INVOICE_STATES } from "../domain.ts";

export function registerInvoices({ bus, store }: Market): void {
  bus.on("invoice.issued", ({ payload }) => {
    if (store.invoices.get(payload.invoiceId)) return;
    store.invoices.save({ id: payload.invoiceId, amount: payload.amount, status: "issued" });
  });

  bus.on("invoice.paid", ({ payload }) => {
    const invoice = store.invoices.get(payload.invoiceId);
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
    invoice.status = "paid";
    store.invoices.save(invoice);
  });

  bus.on("invoice.reminder-due", ({ payload }) => {
    const invoice = store.invoices.get(payload.invoiceId);
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
    invoice.status = "overdue";
    store.invoices.save(invoice);
  });

  bus.on("invoice.voided", ({ payload }) => {
    const invoice = store.invoices.get(payload.invoiceId);
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
    invoice.status = "void";
    store.invoices.save(invoice);
  });
}

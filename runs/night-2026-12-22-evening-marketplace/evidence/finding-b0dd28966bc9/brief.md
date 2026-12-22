# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once an invoice reaches "paid" it never changes state. (`terminal-state:invoice:paid`)

## The smallest history that shows it (scenario `invoice-reminded`)
If events arrive in the legal order invoice.issued, invoice.paid, invoice.reminder-due, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | invoice.issued | invoice-reminded-0 | nominal #1 | acknowledged | invoice i-1: (new) -> issued |
| 1 | invoice.paid | invoice-reminded-2 | nominal #1 | acknowledged | invoice i-1: issued -> paid |
| 2 | invoice.reminder-due | invoice-reminded-1 | nominal #1 | acknowledged | invoice i-1: paid -> overdue |

What broke:
- invoice i-1 left terminal state paid for overdue on event invoice-reminded-1

## Where to look first
- `src/domain.ts:13-13`

```ts
export const TERMINAL_INVOICE_STATES: readonly string[] = ["paid", "void"];
```

- `src/handlers/invoices.ts:12-12`

```ts
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
```

- `src/handlers/invoices.ts:26-26`

```ts
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
```

- `src/app.test.ts:14-20`

```ts
test("a paid invoice cannot be voided", () => {
  const app = startApp();
  send(app, "invoice.issued", { invoiceId: "i-1", amount: 500 });
  send(app, "invoice.paid", { invoiceId: "i-1" });
  send(app, "invoice.voided", { invoiceId: "i-1" });
  assert.equal(app.store.invoices.get("i-1")?.status, "paid");
});
```

- `src/handlers/invoices.ts:17-22`

```ts
  bus.on("invoice.reminder-due", ({ payload }) => {
    const invoice = store.invoices.get(payload.invoiceId);
    if (!invoice) return;
    invoice.status = "overdue";
    store.invoices.save(invoice);
  });
```

- `src/handlers/invoices.ts:5-8`

```ts
  bus.on("invoice.issued", ({ payload }) => {
    if (store.invoices.get(payload.invoiceId)) return;
    store.invoices.save({ id: payload.invoiceId, amount: payload.amount, status: "issued" });
  });
```

- `src/handlers/invoices.ts:10-15`

```ts
  bus.on("invoice.paid", ({ payload }) => {
    const invoice = store.invoices.get(payload.invoiceId);
    if (!invoice || TERMINAL_INVOICE_STATES.includes(invoice.status)) return;
    invoice.status = "paid";
    store.invoices.save(invoice);
  });
```

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.
- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/marketplace/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.

# Repair task

A deterministic lab found a defect in the system under `targets/storefront`.

## The invariant
Once an order reaches "cancelled" it never changes state. (`terminal-state:order:cancelled`)

## The smallest history that shows it (scenario `order-cancelled`)
If events arrive in the legal order order.created, order.cancelled, payment.captured, shipment.requested, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | order.created | evt-o-2-created | nominal #1 | acknowledged | order o-2: (new) -> pending; payment o-2: (new) -> captured; payment.charge(o-2); mail.send(o-2) |
| 1 | order.cancelled | evt-o-2-cancelled | nominal #1 | acknowledged | order o-2: pending -> cancelled; mail.send(o-2) |
| 2 | payment.captured | evt-o-2-created:payment.captured | nominal #1 | acknowledged | order o-2: cancelled -> paid |
| 3 | shipment.requested | evt-o-2-created:payment.captured:shipment.requested | nominal #1 | acknowledged | order o-2: paid -> shipped; shipment shp-o-2: (new) -> booked; courier.book(o-2) |

What broke:
- order o-2 left terminal state cancelled for paid on event evt-o-2-created:payment.captured

## Where to look first
- `src/domain.ts:7-7`

```ts
export const TERMINAL_ORDER_STATES: readonly OrderStatus[] = ["delivered", "cancelled"];
```

- `src/handlers/orders.ts:19-19`

```ts
    if (!order || TERMINAL_ORDER_STATES.includes(order.status)) return;
```

- `src/handlers/payments.ts:4-10`

```ts
  bus.on("payment.captured", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (!order) return;
    order.status = "paid";
    store.orders.save(order);
    bus.publish("shipment.requested", { orderId: order.id }, event);
  });
```

- `src/handlers/orders.ts:6-15`

```ts
  bus.on("order.created", (event) => {
    const { orderId, customerId, amount } = event.payload;
    if (store.orders.get(orderId)) return;
    const order: Order = { id: orderId, customerId, amount, status: "pending" };
    store.orders.save(order);
    gateways.payments.charge(orderId, amount);
    store.payments.save({ id: orderId, orderId, amount, status: "captured" });
    gateways.mail.send(orderId, "order-confirmation");
    bus.publish("payment.captured", { orderId }, event);
  });
```

- `src/handlers/orders.ts:17-23`

```ts
  bus.on("order.cancelled", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (!order || TERMINAL_ORDER_STATES.includes(order.status)) return;
    order.status = "cancelled";
    store.orders.save(order);
    gateways.mail.send(order.id, "order-cancelled");
  });
```

- `src/handlers/shipments.ts:5-16`

```ts
  bus.on("shipment.requested", (event) => {
    const { orderId } = event.payload;
    const shipmentId = shipmentIdFor(orderId);
    if (store.shipments.get(shipmentId)?.status === "booked") return;
    const carrierRef = gateways.courier.book(orderId);
    store.shipments.save({ id: shipmentId, orderId, carrierRef, status: "booked" });
    const order = store.orders.get(orderId);
    if (order?.status === "paid") {
      order.status = "shipped";
      store.orders.save(order);
    }
  });
```

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Do not touch `afterimage.target.ts`.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/storefront/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.

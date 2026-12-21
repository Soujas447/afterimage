# Repair task

A deterministic lab found a defect in the system under `targets/storefront`.

## The invariant
Once an order reaches "delivered" it never changes state. (`terminal-state:order:delivered`)

## The smallest history that shows it (scenario `order-delivered`)
If payment.captured is delivered a second time after shipment.delivered, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | order.created | evt-o-1-created | nominal #1 | acknowledged | order o-1: (new) -> pending; payment o-1: (new) -> captured; payment.charge(o-1); mail.send(o-1) |
| 1 | payment.captured | evt-o-1-created:payment.captured | nominal #1 | acknowledged | order o-1: pending -> paid |
| 2 | shipment.requested | evt-o-1-created:payment.captured:shipment.requested | nominal #1 | acknowledged | order o-1: paid -> shipped; shipment shp-o-1: (new) -> booked; courier.book(o-1) |
| 3 | shipment.delivered | evt-o-1-delivered | nominal #1 | acknowledged | order o-1: shipped -> delivered; shipment shp-o-1: booked -> delivered; mail.send(o-1) |
| 4 | payment.captured | evt-o-1-created:payment.captured | duplicate #1 | acknowledged | order o-1: delivered -> paid |

What broke:
- order o-1 left terminal state delivered for paid on event evt-o-1-created:payment.captured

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

- `src/handlers/shipments.ts:18-29`

```ts
  bus.on("shipment.delivered", (event) => {
    const { orderId } = event.payload;
    const shipment = store.shipments.get(shipmentIdFor(orderId));
    if (!shipment || shipment.status !== "booked") return;
    shipment.status = "delivered";
    store.shipments.save(shipment);
    const order = store.orders.get(orderId);
    if (order?.status !== "shipped") return;
    order.status = "delivered";
    store.orders.save(order);
    gateways.mail.send(orderId, "order-delivered");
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

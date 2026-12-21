# Repair task

A deterministic lab found a defect in the system under `targets/storefront`.

## The invariant
A refund for an order is sent to the payment gateway only once. (`refund-once-per-order`)

## The smallest history that shows it (scenario `order-refunded`)
If refund.requested is delivered a second time after refund.completed, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | order.created | evt-o-3-created | nominal #1 | acknowledged | order o-3: (new) -> pending; payment o-3: (new) -> captured; payment.charge(o-3); mail.send(o-3) |
| 1 | payment.captured | evt-o-3-created:payment.captured | nominal #1 | acknowledged | order o-3: pending -> paid |
| 2 | shipment.requested | evt-o-3-created:payment.captured:shipment.requested | nominal #1 | acknowledged | order o-3: paid -> shipped; shipment shp-o-3: (new) -> booked; courier.book(o-3) |
| 3 | shipment.delivered | evt-o-3-delivered | nominal #1 | acknowledged | order o-3: shipped -> delivered; shipment shp-o-3: booked -> delivered; mail.send(o-3) |
| 4 | refund.requested | evt-o-3-refund-requested | nominal #1 | acknowledged | refund r-3: (new) -> requested; payment.refund(o-3) |
| 5 | refund.completed | evt-o-3-refund-requested:refund.completed | nominal #1 | acknowledged | payment o-3: captured -> refunded; refund r-3: requested -> completed; mail.send(o-3) |
| 6 | refund.requested | evt-o-3-refund-requested | duplicate #1 | acknowledged | payment.refund(o-3) |

What broke:
- effect payment.refund with key o-3 happened 2 times, by event evt-o-3-refund-requested

## Where to look first
- `src/handlers/refunds.ts:14-14`

```ts
    gateways.payments.refund(orderId, amount);
```

- `src/handlers/refunds.ts:6-17`

```ts
  bus.on("refund.requested", (event) => {
    const { refundId, orderId, amount } = event.payload;
    const refund: Refund = store.refunds.get(refundId) ?? {
      id: refundId,
      orderId,
      amount,
      status: "requested",
    };
    gateways.payments.refund(orderId, amount);
    store.refunds.save(refund);
    bus.publish("refund.completed", { refundId, orderId }, event);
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

- `src/handlers/refunds.ts:19-30`

```ts
  bus.on("refund.completed", (event) => {
    const refund = store.refunds.get(event.payload.refundId);
    if (!refund || TERMINAL_REFUND_STATES.includes(refund.status)) return;
    refund.status = "completed";
    store.refunds.save(refund);
    const payment = store.payments.get(refund.orderId);
    if (payment) {
      payment.status = "refunded";
      store.payments.save(payment);
    }
    gateways.mail.send(refund.orderId, "refund-confirmation");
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

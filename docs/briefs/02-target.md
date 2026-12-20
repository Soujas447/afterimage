# Brief 02: the storefront sample service
Create only files under `targets/storefront/`. This is a realistic small event-driven service that AFTERIMAGE will investigate. It is a sample app with seeded ordering faults, and `README.md` there must say so plainly, without listing which handlers are faulty. No comment, name or test in the code may hint at a fault.

- `src/bus.ts`: typed handler registry, `on(type, handler)` and `dispatch(event)`.
- `src/store.ts`: in-memory repository for orders, payments, refunds, shipments, with `get`, `save`, `all`. `src/gateways.ts`: payment, courier and mail gateways that record calls.
- `src/handlers/*.ts`: one file per domain, registering with `bus.on("order.created", ...)` string literals. State is changed by assigning string literals to `.status` and calling `save`. Handlers emit events through a `publish(type, payload, cause)` helper.
- Flows: order.created -> payment.captured -> shipment.requested -> shipment.delivered; order.cancelled; refund.requested -> refund.completed; subscription.started / renewed / cancelled.
- Order states: pending, paid, shipped, delivered, cancelled. Refund: requested, completed. Subscription: active, cancelled. Use a `TERMINAL_*` constant for at least orders and refunds, used by at least one guard each.
- Seeded faults, written as mistakes a competent developer makes:
  1. the payment.captured handler sets an order to paid without checking whether it was cancelled;
  2. the refund.requested handler calls the payment gateway's refund every time it runs;
  3. subscription.renewed sets the subscription active without checking whether it was cancelled;
  4. shipment.requested books a courier (`courier.book`) before saving a marker that it did, and the marker check does not cover a retry after the booking.
- Also include correct handlers: order.cancelled respects delivered orders, and shipment.delivered is idempotent and guarded. At least one handler must dedupe by event id correctly.
- `src/app.ts`: `createApp()` wires everything.
- `afterimage.target.ts`: default export `TargetAdapter` (from `../../src/model/types.ts`). `createWorld()` builds a fresh app. Every gateway call becomes an `Effect` with a kind such as `payment.refund`, `courier.book`, `mail.send` and the business id as key. Four to six normal scenarios with correct `causationIds`; note a customer cancellation is caused by order.created, not by payment. Events emitted by handlers must get deterministic ids derived from the causing event id and type. `statedInvariants`: exactly one, effect-once on `payment.refund`.
- `src/app.test.ts`: the ordinary happy-path tests this team would have. They all pass, and one asserts that a cancelled order stays cancelled when it is cancelled twice.

# AFTERIMAGE report: 2026-12-21T02-41-09-947Z

Target: targets/storefront. Started: 2026-12-21T02:41:10.044Z. Closed: 2026-12-21T02:52:54.529Z.

Ledger: 128 records, hash chain intact.

## Needs a person (6)

- Suspicious: order o-1 ends "pending"; every valid ordering ends "delivered". No repair was attempted; a person has to decide whether it is a defect. `81b78ca0fdb4`
- Needs review: courier.book happens at most once for the same business key. Broken on courier.book while handling shipment.requested. No repair was attempted; a person has to decide whether it is a defect. `a43e4e91a06a`
- Suspicious: effect mail.send s-5 happens 3 times; every valid ordering has it 2 times. No repair was attempted; a person has to decide whether it is a defect. `fbef39c8af66`
- Suspicious: subscription s-5 ends "active"; every valid ordering ends "cancelled". No repair was attempted; a person has to decide whether it is a defect. `a67f66e3306b`
- Needs review: Once a subscription reaches "cancelled" it never changes state. Broken on subscription while handling subscription.renewed. No repair was attempted; a person has to decide whether it is a defect. `eff6e3e411d8`
- The branch repairing "Once an order reaches "cancelled" it never changes state. Broken on order while handling payment.captured." is verified. A person reviews and merges it; nothing was merged. `a3216495fabb`

## Verified (1)

- "Once an order reaches "cancelled" it never changes state. Broken on order while handling payment.captured.": tests passed, the SonarQube gate passed, and held-out replay says: 425 held-out histories held. `a3216495fabb` `62d40bfc90c9` `19dfafbd90fb` `f3092a63b7df`

## Attempted, not verified (2)

- "Once an order reaches "delivered" it never changes state. Broken on order while handling payment.captured.": SonarQube gate failed, after 3 attempts. `48c9c9ba3fbe`
- "A refund for an order is sent to the payment gateway only once. Broken on payment.refund while handling refund.requested.": SonarQube gate failed, after 3 attempts. `8d5ad9704b0c`

## Unresolved (0)

No confirmed finding is waiting.

## What went wrong (0)

Nothing recorded went wrong.

## Checks that never ran (2)

- held-out replay never ran for "Once an order reaches "delivered" it never changes state. Broken on order while handling payment.captured.". `657bfe145094`
- held-out replay never ran for "A refund for an order is sent to the payment gateway only once. Broken on payment.refund while handling refund.requested.". `6693cb5e4a0a`

---

Every branch is still unmerged, as designed; the last click remains yours.

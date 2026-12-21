# AFTERIMAGE report: night-2026-12-21

Target: targets/storefront. Started: 2026-12-21T04:49:31.368Z. Closed: 2026-12-21T10:49:31.427Z.

Ledger: 178 records, hash chain intact.

## Needs a person (8)

- Suspicious: order o-1 ends "pending"; every valid ordering ends "delivered". No repair was attempted; a person has to decide whether it is a defect. `10666fdc7c54`
- Needs review: courier.book happens at most once for the same business key. Broken on courier.book while handling shipment.requested. No repair was attempted; a person has to decide whether it is a defect. `62307be2a06d`
- Suspicious: effect mail.send s-5 happens 3 times; every valid ordering has it 2 times. No repair was attempted; a person has to decide whether it is a defect. `ad158880588e`
- Suspicious: subscription s-5 ends "active"; every valid ordering ends "cancelled". No repair was attempted; a person has to decide whether it is a defect. `8d85a8bf73d6`
- Needs review: Once a subscription reaches "cancelled" it never changes state. Broken on subscription while handling subscription.renewed. No repair was attempted; a person has to decide whether it is a defect. `9b58c5cbcb65`
- The branch repairing "Once an order reaches "delivered" it never changes state. Broken on order while handling payment.captured." is verified. A person reviews and merges it; nothing was merged. `f92e3e523cef`
- The branch repairing "Once an order reaches "cancelled" it never changes state. Broken on order while handling payment.captured." is verified. A person reviews and merges it; nothing was merged. `7917b3f48704`
- The branch repairing "A refund for an order is sent to the payment gateway only once. Broken on payment.refund while handling refund.requested." is verified. A person reviews and merges it; nothing was merged. `ed0780cc7756`

## Verified (3)

- "Once an order reaches "delivered" it never changes state. Broken on order while handling payment.captured.": tests passed, the SonarQube gate passed, and held-out replay says: 425 held-out histories held. `f92e3e523cef` `56a1a6a7ddc9` `2fb07ab1912d` `d1cf9cc525fa`
- "Once an order reaches "cancelled" it never changes state. Broken on order while handling payment.captured.": tests passed, the SonarQube gate passed, and held-out replay says: 425 held-out histories held. `7917b3f48704` `773420ad4396` `b06fbbb22f64` `743d20b5e3c0`
- "A refund for an order is sent to the payment gateway only once. Broken on payment.refund while handling refund.requested.": tests passed, the SonarQube gate passed, and held-out replay says: 425 held-out histories held. `ed0780cc7756` `da842d2a0de1` `40a4a2474cc6` `cc56aa659dde`

## Attempted, not verified (0)

No repair was attempted and left unverified.

## Unresolved (0)

No confirmed finding is waiting.

## What went wrong (2)

- took over a stale lock left by process 39120 `3a3cde24243a`
- The run was interrupted and resumed 1 time. `ea8a1f1f94de`

## Checks that never ran (0)

No check is recorded as skipped.

## How Tirion, SonarQube and Omega were used

- Tirion repaired in 4 session(s), 1 of them continuing an earlier session: 323389 input and 4763 output tokens, estimated $0.01, of which the subscription covered $0.01. 4 transcript(s) exported as evidence.
- Tirion's secret scan, on SonarQube's secret rules, before any push: 4 clean.
- SonarQube quality gate on the repair pull requests: 4 passed.
- SonarQube quality gate on main, read by the auditor during the night: 26 OK, 2 unavailable.
- Omega ran every investigation as a checkpointed workflow (1 resumed from a checkpoint) and filed 3 evidence proof receipt(s):
  - afterimage-finding-409313c0b853-f0092fbd2f91: passed, integrity verified; test passed secrets passed gate passed replay passed
  - afterimage-finding-28ebf0bd89ad-f24ba2cf2f45: passed, integrity verified; test passed secrets passed gate passed replay passed
  - afterimage-finding-13551eec1b12-2a82ffacda41: passed, integrity verified; test passed secrets passed gate passed replay passed

---

Every branch is still unmerged, as designed; the last click remains yours.

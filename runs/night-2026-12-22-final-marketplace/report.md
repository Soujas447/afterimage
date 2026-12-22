# AFTERIMAGE report: night-2026-12-22-final-marketplace

Target: targets/marketplace. Started: 2026-12-22T03:47:57.159Z. Closed: 2026-12-22T09:47:57.237Z.

Ledger: 507 records, hash chain intact.

## Needs a person (25)

- Suspicious: booking b-1 ends "expired"; every valid ordering ends "confirmed". No repair was attempted; a person has to decide whether it is a defect. `195b96972eb2`
- Suspicious: booking b-1 ends "held"; every valid ordering ends "confirmed". No repair was attempted; a person has to decide whether it is a defect. `f918472a8f54`
- Needs review: invoice i-1 ends "issued"; the nominal ordering ends "paid". No repair was attempted; a person has to decide whether it is a defect. `f36241f541ae`
- Suspicious: payout p-1 ends "requested"; every valid ordering ends "settled". No repair was attempted; a person has to decide whether it is a defect. `aa86cad23db8`
- Needs review: auction a-1 ends with highest 50; the nominal ordering ends with highest 95. No repair was attempted; a person has to decide whether it is a defect. `3c30be3ab3be`
- Suspicious: account c-1 ends with points 200; every valid ordering ends with points 100. No repair was attempted; a person has to decide whether it is a defect. `ce182aa04110`
- Needs review: dispute d-1 ends "open"; the nominal ordering ends "resolved". No repair was attempted; a person has to decide whether it is a defect. `bbe24c5a1750`
- Needs review: itemReturn r-1 ends "waived"; the nominal ordering ends "received". No repair was attempted; a person has to decide whether it is a defect. `d05fceb47ef6`
- Suspicious: verification v-1 ends "approved"; every valid ordering ends "expired". No repair was attempted; a person has to decide whether it is a defect. `bea68d13b1c0`
- Suspicious: verification v-1 ends "pending"; every valid ordering ends "expired". No repair was attempted; a person has to decide whether it is a defect. `4567c67abf6d`
- Suspicious: giftCard g-1 ends "inactive"; every valid ordering ends "redeemed". No repair was attempted; a person has to decide whether it is a defect. `776659661b96`
- Needs review: parcel x-1 ends with depot "origin"; the nominal ordering ends with depot "north". No repair was attempted; a person has to decide whether it is a defect. `880a23b31645`
- Needs review: parcel x-1 ends "dispatched"; the nominal ordering ends "delivered". No repair was attempted; a person has to decide whether it is a defect. `186f9ee77ece`
- "Once a booking reaches "expired" it never changes state. Broken on booking while handling booking.paid." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `6369c8a67a5e` `9d0dd78c944c`
- "Once an invoice reaches "paid" it never changes state. Broken on invoice while handling invoice.reminder-due." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `009fc2a51cc8` `4323131f3808`
- "A payout is transferred to the seller's bank only once. Broken on bank.transfer while handling payout.approved." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `8438226772e0` `444b3526c0c8`
- "The winner of an auction is charged only once. Broken on card.charge while handling sale.created." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `5c9ec4d6ed39` `7f07663c20f7`
- "Once an auction reaches "closed" it never changes state. Broken on auction while handling bid.placed." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `43b7ea6b3e05` `0d7e192d6131`
- "A reward issues only one voucher. Broken on voucher.issue while handling reward.unlocked." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `2348b3417d6c` `66ee0cdb8c33`
- "Once a dispute reaches "resolved" it never changes state. Broken on dispute while handling dispute.evidence-added." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `7304f83ec0d3` `d79c9c06b532`
- "Only one shipping label is bought for a return. Broken on carrier.buyLabel while handling return.requested." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `efa903c1a615` `540763ecddc8`
- "A return is refunded only once. Broken on card.refund while handling return.received." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `07904018aaa1` `50af8803c0a5`
- "Once a verification reaches "approved" it never changes state. Broken on verification while handling verification.timed-out." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `92ea4c425a47` `cab94f0c304e`
- "Once a giftCard reaches "redeemed" it never changes state. Broken on giftCard while handling gift-card.activated." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `4e10bc8d4dae` `98875f07dc7e`
- "Once a parcel reaches "delivered" it never changes state. Broken on parcel while handling parcel.scanned." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `a1777633c405` `04ddfcba3a86`

## Verified (0)

Nothing was verified.

## All repairs together (0)

The repairs were not tried together in this run.

## Attempted, not verified (12)

- "Once a booking reaches "expired" it never changes state. Broken on booking while handling booking.paid.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `9d0dd78c944c`
- "Once an invoice reaches "paid" it never changes state. Broken on invoice while handling invoice.reminder-due.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `4323131f3808`
- "A payout is transferred to the seller's bank only once. Broken on bank.transfer while handling payout.approved.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `444b3526c0c8`
- "The winner of an auction is charged only once. Broken on card.charge while handling sale.created.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `7f07663c20f7`
- "Once an auction reaches "closed" it never changes state. Broken on auction while handling bid.placed.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `0d7e192d6131`
- "A reward issues only one voucher. Broken on voucher.issue while handling reward.unlocked.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `66ee0cdb8c33`
- "Once a dispute reaches "resolved" it never changes state. Broken on dispute while handling dispute.evidence-added.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `d79c9c06b532`
- "Only one shipping label is bought for a return. Broken on carrier.buyLabel while handling return.requested.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `540763ecddc8`
- "A return is refunded only once. Broken on card.refund while handling return.received.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `50af8803c0a5`
- "Once a verification reaches "approved" it never changes state. Broken on verification while handling verification.timed-out.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `cab94f0c304e`
- "Once a giftCard reaches "redeemed" it never changes state. Broken on giftCard while handling gift-card.activated.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `98875f07dc7e`
- "Once a parcel reaches "delivered" it never changes state. Broken on parcel while handling parcel.scanned.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `04ddfcba3a86`

## Unresolved (0)

No confirmed finding is waiting.

## What went wrong (2)

- took over a stale lock left by process 21780 `e295c92d665b`
- The run was interrupted and resumed 1 time. `1d6ec3efa0d7`

## Checks that never ran (16)

- SonarQube did not run for "Once a booking reaches "expired" it never changes state. Broken on booking while handling booking.paid.": no analysis of commit 8f4f1a6b981f0dad468c5ee248299d5e0876fd0c appeared for https://github.com/Soujas447/afterimage/pull/67 in time (last analysed commit: none yet) `6369c8a67a5e`
- SonarQube did not run for "Once an invoice reaches "paid" it never changes state. Broken on invoice while handling invoice.reminder-due.": no analysis of commit ef69b9ba907d0d2ca0f769be1d14b68c6a66e0d1 appeared for https://github.com/Soujas447/afterimage/pull/68 in time (last analysed commit: none yet) `009fc2a51cc8`
- SonarQube did not run for "A payout is transferred to the seller's bank only once. Broken on bank.transfer while handling payout.approved.": no analysis of commit f004d29334c60c2aa2ecb803ea490243bf015280 appeared for https://github.com/Soujas447/afterimage/pull/70 in time (last analysed commit: none yet) `8438226772e0`
- SonarQube did not run for "The winner of an auction is charged only once. Broken on card.charge while handling sale.created.": fetch failed `5c9ec4d6ed39`
- SonarQube did not run for "Once an auction reaches "closed" it never changes state. Broken on auction while handling bid.placed.": no analysis of commit 61cc4d82862a784774debec9893252b5c709e104 appeared for https://github.com/Soujas447/afterimage/pull/74 in time (last analysed commit: none yet) `43b7ea6b3e05`
- SonarQube did not run for "A reward issues only one voucher. Broken on voucher.issue while handling reward.unlocked.": no analysis of commit 03a1eddfcb8daeb1ac9e36bf540b35046308e60e appeared for https://github.com/Soujas447/afterimage/pull/75 in time (last analysed commit: none yet) `2348b3417d6c`
- SonarQube did not run for "Once a dispute reaches "resolved" it never changes state. Broken on dispute while handling dispute.evidence-added.": no analysis of commit 185883129d04f2759881eca9e54b09ad083df9f5 appeared for https://github.com/Soujas447/afterimage/pull/76 in time (last analysed commit: none yet) `7304f83ec0d3`
- SonarQube did not run for "Only one shipping label is bought for a return. Broken on carrier.buyLabel while handling return.requested.": no analysis of commit c48e0d14137a5f102f658866dbad367f76e20601 appeared for https://github.com/Soujas447/afterimage/pull/77 in time (last analysed commit: none yet) `efa903c1a615`
- SonarQube did not run for "A return is refunded only once. Broken on card.refund while handling return.received.": no analysis of commit cbd6b4b86b98fbf3dfa8940e2391c437ef9022c0 appeared for https://github.com/Soujas447/afterimage/pull/78 in time (last analysed commit: none yet) `07904018aaa1`
- SonarQube did not run for "Once a verification reaches "approved" it never changes state. Broken on verification while handling verification.timed-out.": fetch failed `92ea4c425a47`
- SonarQube did not run for "Once a giftCard reaches "redeemed" it never changes state. Broken on giftCard while handling gift-card.activated.": fetch failed `4e10bc8d4dae`
- SonarQube did not run for "Once a parcel reaches "delivered" it never changes state. Broken on parcel while handling parcel.scanned.": no analysis of commit f1067aeedd066d7e3c96f232565e5c62733ebdbd appeared for https://github.com/Soujas447/afterimage/pull/81 in time (last analysed commit: none yet) `a1777633c405`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `c734515a70cd`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `b4ea3b75e77b`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `a988aeea8090`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `b6aacfa938ba`

## How Tirion, SonarQube and Omega were used

- Tirion repaired in 12 session(s), 0 of them continuing an earlier session: 911379 input and 11813 output tokens, estimated $0.02, of which the subscription covered $0.02. 12 transcript(s) exported as evidence.
- Tirion's secret scan, on SonarQube's secret rules, before any push: 12 clean.
- SonarQube quality gate on the repair pull requests: 12 unavailable.
- SonarQube quality gate on main, read by the auditor during the night: 18 OK.
- Omega ran every investigation as a checkpointed workflow (1 resumed from a checkpoint) and filed 12 evidence proof receipt(s):
  - afterimage-finding-7a3b0c786f92-8f4f1a6b981f: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-b0dd28966bc9-ef69b9ba907d: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-376bc670c8cf-f004d29334c6: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-4b62169fc489-f3e2bd22d42a: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-44284855e8c3-61cc4d82862a: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-62ea79e865fd-03a1eddfcb8d: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-d30fedcb7ddc-185883129d04: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-7a7e29b49f93-c48e0d14137a: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-a91314df287a-cbd6b4b86b98: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-0a85c3f36cbc-c365ca1dddcd: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-f3c31ed7b616-9fbd9363b77d: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-1f5b32ed86dd-f1067aeedd06: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed

---

A quality gate that does not run passes nothing, and has been recorded as exactly that.

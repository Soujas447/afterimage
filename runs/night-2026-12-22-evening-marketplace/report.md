# AFTERIMAGE report: night-2026-12-22-evening-marketplace

Target: targets/marketplace. Started: 2026-12-22T16:38:53.967Z. Closed: 2026-12-22T22:38:54.051Z.

Ledger: 531 records, hash chain intact.

## Good morning

- Found 12 confirmed bugs: 12 repaired and verified.
- Needs you: 12 repair branches to review (nothing was merged), and 13 odd results to judge.
- Went wrong: 2 problems, listed below, including 1 stop that the run picked up again from its checkpoint.
- Never checked: 4 checks did not run, and each one is listed below.

## Needs a person (25)

- Suspicious: booking b-1 ends "expired"; every valid ordering ends "confirmed". No repair was attempted; a person has to decide whether it is a defect. `b224061db330`
- Suspicious: booking b-1 ends "held"; every valid ordering ends "confirmed". No repair was attempted; a person has to decide whether it is a defect. `2c008a449e01`
- Needs review: invoice i-1 ends "issued"; the nominal ordering ends "paid". No repair was attempted; a person has to decide whether it is a defect. `1608fc2edfa5`
- Suspicious: payout p-1 ends "requested"; every valid ordering ends "settled". No repair was attempted; a person has to decide whether it is a defect. `4aab5e5eea18`
- Needs review: auction a-1 ends with highest 50; the nominal ordering ends with highest 95. No repair was attempted; a person has to decide whether it is a defect. `2351474eb025`
- Suspicious: account c-1 ends with points 200; every valid ordering ends with points 100. No repair was attempted; a person has to decide whether it is a defect. `4adbe663159e`
- Needs review: dispute d-1 ends "open"; the nominal ordering ends "resolved". No repair was attempted; a person has to decide whether it is a defect. `c5cd8120f0dc`
- Needs review: itemReturn r-1 ends "waived"; the nominal ordering ends "received". No repair was attempted; a person has to decide whether it is a defect. `ff2d7b5a2a3f`
- Suspicious: verification v-1 ends "approved"; every valid ordering ends "expired". No repair was attempted; a person has to decide whether it is a defect. `1094ce5ad569`
- Suspicious: verification v-1 ends "pending"; every valid ordering ends "expired". No repair was attempted; a person has to decide whether it is a defect. `41faae65ebf0`
- Suspicious: giftCard g-1 ends "inactive"; every valid ordering ends "redeemed". No repair was attempted; a person has to decide whether it is a defect. `4e13799e0757`
- Needs review: parcel x-1 ends with depot "origin"; the nominal ordering ends with depot "north". No repair was attempted; a person has to decide whether it is a defect. `08c60b751901`
- Needs review: parcel x-1 ends "dispatched"; the nominal ordering ends "delivered". No repair was attempted; a person has to decide whether it is a defect. `ced615ecebf6`
- The branch repairing "Once a booking reaches "expired" it never changes state. Broken on booking while handling booking.paid." is verified. A person reviews and merges it; nothing was merged. `2b4faeb98402`
- The branch repairing "Once an invoice reaches "paid" it never changes state. Broken on invoice while handling invoice.reminder-due." is verified. A person reviews and merges it; nothing was merged. `30b2a8a43698`
- The branch repairing "A payout is transferred to the seller's bank only once. Broken on bank.transfer while handling payout.approved." is verified. A person reviews and merges it; nothing was merged. `f2abddd524ef`
- The branch repairing "The winner of an auction is charged only once. Broken on card.charge while handling sale.created." is verified. A person reviews and merges it; nothing was merged. `8555947ebfed`
- The branch repairing "Once an auction reaches "closed" it never changes state. Broken on auction while handling bid.placed." is verified. A person reviews and merges it; nothing was merged. `3f5985bd5fe6`
- The branch repairing "A reward issues only one voucher. Broken on voucher.issue while handling reward.unlocked." is verified. A person reviews and merges it; nothing was merged. `c2e46020fb81`
- The branch repairing "Once a dispute reaches "resolved" it never changes state. Broken on dispute while handling dispute.evidence-added." is verified. A person reviews and merges it; nothing was merged. `ae6e84e8e0cc`
- The branch repairing "Only one shipping label is bought for a return. Broken on carrier.buyLabel while handling return.requested." is verified. A person reviews and merges it; nothing was merged. `17c53e642cbe`
- The branch repairing "A return is refunded only once. Broken on card.refund while handling return.received." is verified. A person reviews and merges it; nothing was merged. `7058e614ec14`
- The branch repairing "Once a verification reaches "approved" it never changes state. Broken on verification while handling verification.timed-out." is verified. A person reviews and merges it; nothing was merged. `8a272973074c`
- The branch repairing "Once a giftCard reaches "redeemed" it never changes state. Broken on giftCard while handling gift-card.activated." is verified. A person reviews and merges it; nothing was merged. `3b637eb33b00`
- The branch repairing "Once a parcel reaches "delivered" it never changes state. Broken on parcel while handling parcel.scanned." is verified. A person reviews and merges it; nothing was merged. `1d8c170236dd`

## Verified (12)

- "Once a booking reaches "expired" it never changes state. Broken on booking while handling booking.paid.": tests passed, the SonarQube gate passed, and held-out replay says: 831 held-out histories held. A second agent tried to break it: 7 histories proposed by the critic held. `2b4faeb98402` `a5880f2b5cd9` `8c747823bbff` `859919bbbfe2` `29715fe7174c`
- "Once an invoice reaches "paid" it never changes state. Broken on invoice while handling invoice.reminder-due.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 6 histories proposed by the critic held. `30b2a8a43698` `15084c9a962d` `0de6531640ec` `b34f5eba4796` `4a1984d429ea`
- "A payout is transferred to the seller's bank only once. Broken on bank.transfer while handling payout.approved.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 6 histories proposed by the critic held. `f2abddd524ef` `486562248b3a` `3099f3a29d8d` `0466c1156967` `01fce3079990`
- "The winner of an auction is charged only once. Broken on card.charge while handling sale.created.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 8 histories proposed by the critic held. `8555947ebfed` `db60b8cdd3c9` `12ad286e0a32` `340bf7c07007` `325e793e298b`
- "Once an auction reaches "closed" it never changes state. Broken on auction while handling bid.placed.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 7 histories proposed by the critic held. `3f5985bd5fe6` `b93e15109cce` `509614401012` `5d424b6bc5c6` `3fa9e2332a19`
- "A reward issues only one voucher. Broken on voucher.issue while handling reward.unlocked.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 7 histories proposed by the critic held. `c2e46020fb81` `a16812882576` `b0282aa6d115` `bccd9c4d45d9` `e01b03ae4970`
- "Once a dispute reaches "resolved" it never changes state. Broken on dispute while handling dispute.evidence-added.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 8 histories proposed by the critic held. `ae6e84e8e0cc` `237aaa27e100` `5389469c35a3` `1663d0c46d9f` `2ac183c1681e`
- "Only one shipping label is bought for a return. Broken on carrier.buyLabel while handling return.requested.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 8 histories proposed by the critic held. `17c53e642cbe` `b43f7fe39f7a` `8b8f1a89f248` `72727298219a` `d17174ddb4af`
- "A return is refunded only once. Broken on card.refund while handling return.received.": tests passed, the SonarQube gate passed, and held-out replay says: 831 held-out histories held. A second agent tried to break it: 6 histories proposed by the critic held. `7058e614ec14` `2ee6728da454` `177161245c43` `f0dd388e8f44` `cbd8ebf34f48`
- "Once a verification reaches "approved" it never changes state. Broken on verification while handling verification.timed-out.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 6 histories proposed by the critic held. `8a272973074c` `03d984a55729` `726bfa957388` `920b9d99a670` `ea7b01b75d56`
- "Once a giftCard reaches "redeemed" it never changes state. Broken on giftCard while handling gift-card.activated.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 6 histories proposed by the critic held. `3b637eb33b00` `208c4d05feb2` `6810bb5df43f` `9ef90b8cd90b` `9575003530e0`
- "Once a parcel reaches "delivered" it never changes state. Broken on parcel while handling parcel.scanned.": tests passed, the SonarQube gate passed, and held-out replay says: 832 held-out histories held. A second agent tried to break it: 8 histories proposed by the critic held. `1d8c170236dd` `36ea58a327d5` `1adfce512bef` `234696ef26cd` `744b3c5b87a4`

## All repairs together (2)

- 12 verified repairs on one branch: verified (tests passed, SonarQube passed, held-out replay passed). A person reviews and merges it: https://github.com/Soujas447/afterimage/pull/97 `68f01de2f1bc`
- After the repairs: 0 new confirmed fault(s) surfaced. `f1d49e61be5d`

## Attempted, not verified (0)

No repair was attempted and left unverified.

## Unresolved (0)

No confirmed finding is waiting.

## What went wrong (2)

- took over a stale lock left by process 40248 `9a15944e1c78`
- The run was interrupted and resumed 1 time. `1e4f63ea5882`

## Checks that never ran (4)

- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `1b74904f1aed`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `f164b037eea9`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `6cf36a387978`
- invariants never exercised, so their silence proves nothing: terminal-state:booking:cancelled, terminal-state:invoice:void `0365b7859524`

## How Tirion, SonarQube and Omega were used

- Tirion repaired in 12 session(s), 0 of them continuing an earlier session: 982909 input and 11745 output tokens, estimated $0.03, of which the subscription covered $0.03. 12 transcript(s) exported as evidence.
- Tirion's secret scan, on SonarQube's secret rules, before any push: 13 clean.
- SonarQube quality gate on the repair pull requests: 13 passed.
- SonarQube quality gate on main, read by the auditor during the night: 26 OK.
- Omega ran every investigation as a checkpointed workflow (1 resumed from a checkpoint) and filed 13 evidence proof receipt(s):
  - afterimage-finding-7a3b0c786f92-51b2542162b9: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-b0dd28966bc9-4293e55c2526: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-376bc670c8cf-35a3072583cc: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-4b62169fc489-16d0abc7c765: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-44284855e8c3-aee45b9fb10c: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-62ea79e865fd-b9b5f9d0b5b7: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-d30fedcb7ddc-565ed23f244f: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-7a7e29b49f93-813c6ff15e20: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-a91314df287a-2d4a31e849c5: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-0a85c3f36cbc-d36f18bdf6b9: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-f3c31ed7b616-28056f1d5daa: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-finding-1f5b32ed86dd-45be90740ba3: passed, integrity verified; test passed secrets passed gate passed replay passed challenge passed
  - afterimage-combined-58edc315907a: passed, integrity verified; test passed secrets passed gate passed replay passed

---

Every branch is still unmerged, as designed; the last click remains yours.

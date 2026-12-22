# AFTERIMAGE report: night-2026-12-22-final-stripe

Target: targets/stripe-webhooks. Started: 2026-12-22T03:47:57.158Z. Closed: 2026-12-22T09:47:57.235Z.

Ledger: 219 records, hash chain intact.

## Needs a person (4)

- "Once a product is deleted it never comes back in the database. Broken on product while handling product.created." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `e33a3ae5a039` `c2b4a2e82bb9`
- "Once a product is deleted it never comes back in the database. Broken on product while handling product.updated." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `fca02c5e0008` `9562f7f3b544`
- "Once a price is deleted it never comes back in the database. Broken on price while handling price.created." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `fceef7834af9` `c9cd62285b01`
- "Once a price is deleted it never comes back in the database. Broken on price while handling price.updated." passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it. `9421995070f5` `6201ee2ccceb`

## Verified (0)

Nothing was verified.

## All repairs together (0)

The repairs were not tried together in this run.

## Attempted, not verified (4)

- "Once a product is deleted it never comes back in the database. Broken on product while handling product.created.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `c2b4a2e82bb9`
- "Once a product is deleted it never comes back in the database. Broken on product while handling product.updated.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `9562f7f3b544`
- "Once a price is deleted it never comes back in the database. Broken on price while handling price.created.": replay passed, but SonarQube did not run, so it is not verified, after 1 attempt. `c9cd62285b01`
- "Once a price is deleted it never comes back in the database. Broken on price while handling price.updated.": replay passed, but SonarQube did not run, so it is not verified, after 3 attempts. `6201ee2ccceb`

## Unresolved (0)

No confirmed finding is waiting.

## What went wrong (0)

Nothing recorded went wrong.

## Checks that never ran (4)

- SonarQube did not run for "Once a product is deleted it never comes back in the database. Broken on product while handling product.created.": no analysis of commit d03726322efb7c584d3d4a6945466648da511caf appeared for https://github.com/Soujas447/afterimage/pull/66 in time (last analysed commit: none yet) `e33a3ae5a039`
- SonarQube did not run for "Once a product is deleted it never comes back in the database. Broken on product while handling product.updated.": no analysis of commit 8c86cd888b534f1db96fc44893955f706f0a0e53 appeared for https://github.com/Soujas447/afterimage/pull/69 in time (last analysed commit: none yet) `fca02c5e0008`
- SonarQube did not run for "Once a price is deleted it never comes back in the database. Broken on price while handling price.created.": no analysis of commit 794a09bb6b3e4bee0ccbe2583d0865cf8b87cd0e appeared for https://github.com/Soujas447/afterimage/pull/71 in time (last analysed commit: none yet) `fceef7834af9`
- SonarQube did not run for "Once a price is deleted it never comes back in the database. Broken on price while handling price.updated.": fetch failed `9421995070f5`

## How Tirion, SonarQube and Omega were used

- Tirion repaired in 6 session(s), 2 of them continuing an earlier session: 799078 input and 8633 output tokens, estimated $0.02, of which the subscription covered $0.02. 6 transcript(s) exported as evidence.
- Tirion's secret scan, on SonarQube's secret rules, before any push: 6 clean.
- SonarQube quality gate on the repair pull requests: 6 unavailable.
- SonarQube quality gate on main, read by the auditor during the night: 22 OK, 1 unavailable.
- Omega ran every investigation as a checkpointed workflow (0 resumed from a checkpoint) and filed 4 evidence proof receipt(s):
  - afterimage-finding-6e1678ea4432-d03726322efb: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-3642a30ae9bf-8c86cd888b53: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-749e73555e6f-794a09bb6b3e: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed
  - afterimage-finding-b460aa04ed62-ffb8e7cd47f4: passed, integrity verified; test passed secrets passed gate skipped replay passed challenge passed

---

A quality gate that does not run passes nothing, and has been recorded as exactly that.

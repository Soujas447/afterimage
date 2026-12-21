# Redactions in this run folder
This folder is the run as the crew wrote it, with one exception. The run was made before the CLI recorded targets relative to the checkout (fixed later on 21 Dec), so it recorded the target as an absolute path that contains the local Windows user name. In `state.json`, `mailbox.json` and `report.md`, that absolute path was replaced with `targets/storefront`, one occurrence in each file. Nothing else was changed.

`ledger.jsonl`, `night.log` and `evidence/` are untouched. The ledger never contained the path, so `node src/cli.ts verify-ledger --run runs/2026-12-21T02-41-09-947Z` still checks the full hash chain.

# What this copy leaves out
This folder is the run as the crew wrote it, minus some files. When Tirion exports a session as HTML it also writes a machine-readable twin in a `.html.atif` folder. Those files contain the local Windows user name in absolute paths, so the 5 folders were left out.

Of the 5 HTML transcripts, 2 were left out for the same reason: `evidence/finding-6e1678ea4432/tirion-session-1.html` (the product repair) and `evidence/finding-6e1678ea4432/critic-session-21f386ad8b2f.html` (the critic's review of it). In both, the path is in a notice that names a file in Tirion's workspace. Nothing was redacted, so what is here is exactly what was written. What those sessions did is still recorded in the ledger, `night.log` and the finding's `tirion.json`, `critic.json`, `diff.patch` and `tests.txt`. The other 3 transcripts, the price repair, the critic's review of it and the merger session, are in `tirion-transcripts.zip`, byte for byte.

No file that is here was changed. `node src/cli.ts verify-ledger --run runs/night-2026-12-23-merge-stripe` checks the full hash chain.

# What this copy leaves out
This folder is the run as the crew wrote it, minus some files. When Tirion exports a session as HTML it also writes a machine-readable twin in a `.html.atif` folder. Those files contain the local Windows user name in absolute paths, so the 5 folders were left out.

Of the 5 HTML transcripts, 3 were left out for the same reason: the local Windows user name appears in file paths inside them. They are the three repair sessions, `evidence/finding-6e1678ea4432/tirion-session-1.html`, `evidence/finding-749e73555e6f/tirion-session-1.html` and `evidence/finding-749e73555e6f/tirion-session-2.html`. In the first, the paths are in an error a test run printed while Tirion worked; in the other two, they are the path of Tirion's workspace. Nothing was redacted, so what is here is exactly what was written. What each of those sessions did is still recorded in the ledger, `night.log` and each finding's `tirion.json`, `diff.patch` and `tests.txt`. The 2 critic transcripts are in `tirion-transcripts.zip`, byte for byte.

No file that is here was changed. `node src/cli.ts verify-ledger --run runs/night-2026-12-22-evening-stripe` checks the full hash chain.

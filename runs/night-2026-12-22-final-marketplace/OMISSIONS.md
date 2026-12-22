# What this copy leaves out
This folder is the run as the crew wrote it, minus one kind of file. When Tirion exports a session as HTML it also writes a machine-readable twin in a `.html.atif` folder. Those files contain the local Windows user name in absolute paths, so the 24 folders were left out, as was the run's lock file. The 24 HTML transcripts, repair and critic sessions alike, are in `tirion-transcripts.zip`, byte for byte, because they share one page template that SonarQube would count as duplicated code. Unzip it in this folder and the interface links them again.

No file that is here was changed. `node src/cli.ts verify-ledger --run runs/night-2026-12-22-final-marketplace` checks the full hash chain.

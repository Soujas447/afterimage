# What this copy leaves out
This folder is the run as the crew wrote it, minus one kind of file. When Tirion exports a session as HTML it also writes a machine-readable twin in a `tirion-session-<n>.html.atif` folder. Those files contain the local Windows user name in absolute paths, so the four folders were left out. The HTML transcripts of the same four sessions are in `tirion-transcripts.zip`, byte for byte. They are zipped because they share one page template, which SonarQube counts as duplicated code in this repository. Unzip it in this folder and the interface links them again.

No file that is here was changed. `node src/cli.ts verify-ledger --run runs/night-2026-12-21` checks the full hash chain.

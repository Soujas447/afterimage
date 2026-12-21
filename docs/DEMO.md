# Demo script (under 3 minutes)

Recorded against the six-hour run. Times are targets.

| Time | Screen | Say |
|---|---|---|
| 0:00 | Overview | "Every handler succeeds, nothing throws, and a cancelled order is paid anyway. AFTERIMAGE hunts for histories that should never exist, and has Tirion fix them overnight." |
| 0:15 | Overview, headline and tool cards | What the night did: repairs verified, rejected, waiting for a person. Tirion sessions, SonarQube gates, Omega receipts. |
| 0:35 | Investigation, history drawing | The minimal history: the delivery that broke the rule, and the valid order beside it. |
| 0:55 | Repair attempts and Tirion sessions | Attempt 1 passed tests and SonarQube, but the held-out replay found problems in histories Tirion never saw. The retry resumed the same session and fixed the cause. Open one transcript. |
| 1:20 | Secret scan, SonarQube, receipt | Secret scan before the push, the gate on the PR for the pushed commit, and the Omega proof receipt tying the four checks to one commit. |
| 1:40 | Crew | Seven agents handing work through Omega's mailbox. Every answer's ledger hashes are present. |
| 2:00 | Terminal and Overnight | Pull the plug: kill the process mid-repair, run `resume`, and show "checkpoint restored" on the Overnight screen. Show `verify-ledger` saying the chain is intact. |
| 2:35 | GitHub | The pull requests, open and never merged, with SonarQube's verdict on each. |
| 2:50 | Report | The morning report, every claim with its hash. Close. |

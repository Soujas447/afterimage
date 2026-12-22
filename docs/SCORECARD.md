# AFTERIMAGE against the judging criteria

Each claim names a file or screen where it can be checked. Anything not done yet says so.

## Tirion and SonarQube (25)
- **Tirion makes every repair.** No other agent changes code at run time. Each repair is a headless session in its own worktree: workspace access only, network closed, any permission prompt fails, nine environment variables passed through (`src/crew/tirion.ts`).
- **A retry resumes the same Tirion session** with the reason it failed (`--resume`, `src/crew/investigation.ts`).
- **Tirion's own record of each session** (`sessions export --html`) is evidence, linked from the investigation screen. Tokens and cost per session are in the ledger and the report.
- **Tirion's secret scanner, on SonarQube's secret rules,** checks every repair before it is pushed (`src/crew/tirionTools.ts`).
- **The SonarQube Cloud quality gate judges every repair pull request,** for the exact pushed commit. Failing conditions go back to Tirion as advice, with the duplicated files named from the measures API (`src/crew/gate.ts`).
- **The auditor reads main's own gate** every round.
- **Main passes the "Sonar way" gate,** unchanged. Our code has 0 open issues; one is open in Vercel's `utils/helpers.ts`, a slow regular expression we left as it is because that code is kept unmodified: <https://sonarcloud.io/project/overview?id=Soujas447_afterimage>.
- **Evidence:** in [`runs/2026-12-21T02-41-09-947Z`](../runs/2026-12-21T02-41-09-947Z), PR #2 passed the gate and was verified. On PRs #1 and #3, SonarQube failed Tirion's later attempts for duplicated test code. The record keeps those failures.

## Omega (25)
- **One Omega workflow per investigation,** eight tool steps, with a checkpoint saved before each step (`AgentWorkflowRunner`, `runner.resume`).
- **A killed process resumes** without repeating a finished step. A test kills a child process with SIGKILL during a repair and resumes it (`src/crew/investigation.test.ts`).
- **Eight agents hand work over through Omega's file mailbox,** with claims and acknowledgements (`src/crew/mailbox.ts`).
- **Tirion runs through Omega's `CommandSubagentRunner`** in a `LocalSandbox` that inherits no environment.
- **Omega traces every tool call** to `runs/<run>/traces/`.
- **Omega files an evidence proof receipt** for every settled repair (`runs/<run>/proof-receipts.json`), with a fingerprint and an integrity check.
- **A six-hour night:** [`runs/night-2026-12-21`](../runs/night-2026-12-21), 04:49:31 to 10:49:31 UTC on 21 December. Three confirmed faults, three verified repairs (pull requests left open), four Tirion sessions, 178 ledger records with the chain intact.
- **The pull-the-plug test** is in the same run. At 04:50:11 the whole process tree was killed while Tirion was working. At 04:50:27 the run took over the stale lock and resumed from checkpoint 2; reproduction and diagnosis were not repeated. Nobody touched it after that.
- **What that night does not show:** six hours of repairs. The repairs were finished by 04:57. After that the run watched for a new revision, with a heartbeat and a check of main's gate every 15 minutes. Two of those checks could not reach SonarQube and are recorded as unavailable.
- **Two more six-hour runs on 22 December,** with the critic: [`runs/night-2026-12-22-final-marketplace`](../runs/night-2026-12-22-final-marketplace) (12 findings, killed at 03:48:15 UTC during a repair and resumed from checkpoint 2 twelve seconds later; 507 records) and [`runs/night-2026-12-22-final-stripe`](../runs/night-2026-12-22-final-stripe) (4 findings on Vercel's code; 219 records). All 16 repairs passed tests, secret scan, held-out replay and the critic. *None is verified,* because SonarQube Cloud did not analyse their pull requests during its outage that day, and the crew does not verify without the gate.

## Agents working together (20)
- **Eight roles:** cartographer, analyst, experimenter, investigator, repairer (Tirion), verifier, critic (a second Tirion session), auditor. Each does one job and hands the result on.
- **The Crew screen** shows every handoff in order, what came back, and whether the ledger records it cites exist. In the first verified run (`2026-12-21T02-41-09-947Z`), 115 of 115 cited records are in the ledger.
- **Two agents that disagree, and a lab that settles it.** The critic tries to break each repair with new event histories, and only what the lab confirms counts (`src/crew/critic.ts`). Tried by hand on 21 December (results in [DEVLOG.md](DEVLOG.md)); *no published run includes it yet.*
- **One cause, one repair.** Before a finding is handed to Tirion, the investigator checks whether an earlier repair already removes it (`covered`). On Vercel's webhook, four findings come from two causes, and that check pairs them exactly.
- **Deterministic agents find and judge; Tirion repairs.** The model sees one minimal history. It never sees the histories used to judge it.

## Real team trust (20)
- **An append-only ledger,** each record hash-chained to the one before it (`verify-ledger`). Every record is tagged fact, inference, hypothesis or verdict.
- **Nothing reaches `verified` without all four gates:** tests, secret scan, SonarQube and held-out replay. A gate that did not run is recorded as not run, and without a secret scan nothing is published. (Two runs started on 21 December before that rule was enforced; see [DEVLOG.md](DEVLOG.md).)
- **One pull request to review, not a pile.** Verified repairs are merged onto one branch and judged again together (`src/crew/combine.ts`). Built and tested on 21 December; *no published run includes it yet.*
- **Repairs wait as pull requests.** Nothing is merged. Each run has its own branches, so it never pushes over an earlier run's pull request.
- **The morning report and the interface are read-only.** They show only what the run's files record, with ledger hashes next to the claims.
- **Failures stay in the record.** The first verified run keeps an overfitted repair caught by the replay and copied tests caught by SonarQube.
- **Redaction is documented.** The only edit to a run log removed a machine path, and it is listed in that run's `REDACTIONS.md`. The ledger was never edited.
- **Tirion never gets credentials:** the GitHub token is not in its environment, and its sandbox has no network.

## Demo (10)
- Script: [DEMO.md](DEMO.md). The video is *not yet recorded*.

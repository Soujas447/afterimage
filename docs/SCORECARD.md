# AFTERIMAGE against the judging criteria

Each claim names a file or screen where it can be checked. Anything not done yet says so.

## Tirion and SonarQube (25)
- **Tirion makes every repair.** No other agent changes code at run time. Each repair is a headless session in its own worktree: workspace access only, network closed, any permission prompt fails, nine environment variables passed through (`src/crew/tirion.ts`).
- **A retry resumes the same Tirion session** with the reason it failed (`--resume`, `src/crew/investigation.ts`).
- **Tirion's own record of each session** (`sessions export --html`) is evidence, linked from the investigation screen. Tokens and cost per session are in the ledger and the report.
- **Tirion's secret scanner, on SonarQube's secret rules,** checks every repair before it is pushed (`src/crew/tirionTools.ts`).
- **The SonarQube Cloud quality gate judges every repair pull request,** for the exact pushed commit. Failing conditions go back to Tirion as advice, with the duplicated files named from the measures API (`src/crew/gate.ts`).
- **Security hotspots and new-code measures.** Hotspots still to review go back to Tirion like issues. For every passing pull request the crew records SonarQube's measures of the new code (lines, bugs, vulnerabilities, code smells, hotspots, duplication, three ratings); the gate summary, report and SonarQube panel show them (`src/crew/gate.ts`, `src/report/tools.ts`).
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
- **Omega memory carries lessons from night to night** (`src/crew/lessons.ts`, `@future-agi/omega-memory`). When a check sends an attempt back, what it said is kept; when a repair holds, the files it changed are kept. Before the next repair of the same target, Omega ranks the lessons and the top three go into Tirion's brief, marked as earlier evidence. Each recall and each new lesson is a ledger record. A test runs two nights in a row and checks that the second brief carries the first night's SonarQube finding (`src/crew/investigation.test.ts`).
- **A six-hour night:** [`runs/night-2026-12-21`](../runs/night-2026-12-21), 04:49:31 to 10:49:31 UTC on 21 December. Three confirmed faults, three verified repairs (pull requests left for a person, later closed unmerged), four Tirion sessions, 178 ledger records with the chain intact.
- **The pull-the-plug test** is in the same run. At 04:50:11 the whole process tree was killed while Tirion was working. At 04:50:27 the run took over the stale lock and resumed from checkpoint 2; reproduction and diagnosis were not repeated. Nobody touched it after that.
- **What that night does not show:** six hours of repairs. The repairs were finished by 04:57. After that the run watched for a new revision, with a heartbeat and a check of main's gate every 15 minutes. Two of those checks could not reach SonarQube and are recorded as unavailable.
- **Two more six-hour runs on 22 December,** with the critic: [`runs/night-2026-12-22-final-marketplace`](../runs/night-2026-12-22-final-marketplace) (12 findings, killed at 03:48:15 UTC during a repair and resumed from checkpoint 2 twelve seconds later; 507 records) and [`runs/night-2026-12-22-final-stripe`](../runs/night-2026-12-22-final-stripe) (4 findings on Vercel's code; 219 records). All 16 repairs passed tests, secret scan, held-out replay and the critic. *None is verified,* because SonarQube Cloud did not analyse their pull requests during its outage that day, and the crew does not verify without the gate.
- **The final six-hour runs, 22 December, 16:38:53 to 22:38:54 UTC, after SonarQube recovered,** on main at 4279b36. [`runs/night-2026-12-22-evening-marketplace`](../runs/night-2026-12-22-evening-marketplace): *12 of 12 repairs verified.* Each passed tests, a secret scan, the SonarQube gate on its own pull request (#82 to #97), a held-out replay and the critic. All 12 then went onto one branch and passed again together: 9,960 held-out histories held, and 3,456 new ones found no fault left. The run was killed at 16:39:07 UTC while Tirion was repairing, and resumed from checkpoint 2 nine seconds later; 531 records. [`runs/night-2026-12-22-evening-stripe`](../runs/night-2026-12-22-evening-stripe), on Vercel's code: 4 findings from 2 causes, 2 repairs verified and 2 findings covered by them. One repair's first attempt passed its tests and the gate but failed the held-out replay (21 problems), and Tirion fixed it on attempt 2. The two repairs change the same lines of `route.ts`, so only one could go onto the combined branch, and the 2 findings the other fixes remain there; 171 records. One of the auditor's 28 reads of main's gate could not reach SonarQube and is recorded as unavailable.

- **A one-hour run with the merger and Omega memory, 23 December, 02:57:42 to 03:57:42 UTC,** on 6f770f8: [`runs/night-2026-12-23-merge-stripe`](../runs/night-2026-12-23-merge-stripe). Vercel's code again: 2 repairs verified (PRs #98, #99), 2 findings covered. The two repairs conflict in `route.ts` as before; this time the Tirion merger reapplied the price repair, and both went onto one branch that passed tests, 4 replays over 1,280 held-out histories and the gate (PR #100). The repaired service was explored again: 1,290 histories, no fault left. Omega memory recalled the product repair's lesson into the price repair's brief and kept 2 lessons. SonarQube measured 54 new lines in the two repairs: 0 bugs, 0 vulnerabilities, 0 code smells, 0 hotspots. 127 records, chain intact.

## Agents working together (20)
- **Eight roles:** cartographer, analyst, experimenter, investigator, repairer (Tirion), verifier, critic (a second Tirion session), auditor. Each does one job and hands the result on.
- **The Crew screen** shows every handoff in order, what came back, and whether the ledger records it cites exist. In the first verified run (`2026-12-21T02-41-09-947Z`), 115 of 115 cited records are in the ledger.
- **Two agents that disagree, and a lab that settles it.** The critic tries to break each repair with new event histories, and only what the lab confirms counts (`src/crew/critic.ts`). Tried by hand on 21 December (results in [DEVLOG.md](DEVLOG.md)). In the final runs it reviewed all 14 repairs: 102 histories proposed, 99 run, 0 objections confirmed.
- **One cause, one repair.** Before a finding is handed to Tirion, the investigator checks whether an earlier repair already removes it (`covered`). On Vercel's webhook, four findings come from two causes, and that check pairs them exactly.
- **Deterministic agents find and judge; Tirion repairs.** The model sees one minimal history. It never sees the histories used to judge it.

## Real team trust (20)
- **An append-only ledger,** each record hash-chained to the one before it (`verify-ledger`). Every record is tagged fact, inference, hypothesis or verdict.
- **Nothing reaches `verified` without all four gates:** tests, secret scan, SonarQube and held-out replay. A gate that did not run is recorded as not run, and without a secret scan nothing is published. (Two runs started on 21 December before that rule was enforced; see [DEVLOG.md](DEVLOG.md).)
- **One pull request to review, not a pile.** Verified repairs are merged onto one branch and judged again together (`src/crew/combine.ts`). When git cannot apply a repair because another changed the same lines, a Tirion merger session gets both patches and reapplies it, and the whole branch is checked again; if it changes nothing, the repair is left out and named (`src/crew/merger.ts`). In the final marketplace run, all 12 repairs went onto one branch and passed every check again together.
- **Repairs wait as pull requests.** Nothing is merged. Each run has its own branches, so it never pushes over an earlier run's pull request.
- **The morning report and the interface are read-only.** They show only what the run's files record, with ledger hashes next to the claims.
- **Failures stay in the record.** The first verified run keeps an overfitted repair caught by the replay and copied tests caught by SonarQube.
- **Redaction is documented.** The only edit to a run log removed a machine path, and it is listed in that run's `REDACTIONS.md`. The ledger was never edited.
- **Tirion never gets credentials:** the GitHub token is not in its environment, and its sandbox has no network.

## Demo (10)
- Script, transcript and timed subtitles: [DEMO.md](DEMO.md), [demo.srt](demo.srt). Every spoken number is traced to a run file in the script's last column, and the kill-and-resume is recorded live, without a cut.

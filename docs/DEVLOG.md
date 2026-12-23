# Development log

## 2026-12-20
- Read the official rules. Rule 3: the project must be built with Tirion as the main tool, and other AI tools must be disclosed. Claude Code therefore plans, briefs and reviews; Tirion writes the code.
- Installed Tirion 0.5.0.983 and connected it to a Claude Pro plan. Smoke test: it found and fixed a seeded bug headlessly and ran the test.
- Spiked Omega 1.8.3 on Windows: supervised Tirion through `CommandSubagentRunner`, and resumed a SIGKILLed workflow without repeating its finished step. Omega documents subagents as untested on Windows, so this needed checking.
- SonarQube Cloud's free plan analyses branch work only as pull requests into main, so the repair gate uses pull requests. It needs a public repo and a token, which do not exist yet.
- Brief 01 built by Tirion. Its sandbox refused `npm install`, so dependencies are installed outside Tirion and its network stays closed.
- Briefs 02 to 04 built by Tirion in parallel: 76 tests pass. First blind run of the analyser and lab on the storefront took about one second. It confirmed a cancelled order becoming paid in a *legal* ordering, a double refund, and a delivered order reverting to paid, which we had not planned.
- The same run showed three trust problems, now brief 06: impossible histories reported as suspicious, an inferred effect name that never matched the adapter's, and no way to crash inside a handler.
- SonarQube Cloud project created with automatic analysis. First analysis (commit cfb20d3, 3,551 lines): 3 bugs, all S2871 (locale-dependent sort, a real risk here because outcome hashes depend on order), 0 vulnerabilities, 0% duplication. The quality gate was not computed yet. Fixes are in brief 08.
- Results of a public project can be read without a token, so the gate no longer needs a secret.
- Tirion's session for brief 06 was cut off by its provider after 81 seconds. Resumed from the saved session.
- Brief 06 built by Tirion (resumed session, 13 minutes). The same storefront run now executes 2,341 histories in under a second, skips 200 impossible ones, and reports 8 distinct findings: 3 confirmed, 2 for review, 3 suspicious. All four seeded faults are among them. One unplanned finding: a crash just after the charge leaves a paid customer with an order stuck in `pending`, because the redelivered event is ignored.
- Brief 05 built by Tirion in 29 minutes: Omega workflow, mailbox handoffs, hash-chained ledger, worktrees, held-out replay. 29 tests pass, using a test double for the repairer. Not yet run against the real Tirion.
- Live run 1 with the real Tirion (one pass, 79 s): 8 findings, all 3 confirmed ones reproduced 3/3 and delegated. Tirion wrote correct one-line guards each time, then tried `npm`, which PowerShell blocks. Its sandbox ended the session (`permission_fail`), and the crew discarded the edits. 0 verified. Fixes in brief 09.
- Brief 08 built by Tirion: token-free pull request gate, and one locale-independent comparison for all sorting (SonarQube S2871 x3).
- Third SonarQube analysis (9f6b541): reliability fixed, gate still failing. Security rating C from 8 S8707 path-traversal findings, plus S3516, S8786 and S4036. Brief 10.
- Claude Pro quota exhausted at about 21:50 IST. Briefs 07 and 09 stopped mid-way. Their partial edits are left in the working tree, uncommitted.
- Antigravity CLI 1.5.32 available. Added to brief 09 as a read-only reviewer from a different vendor. Its weekly quota is also limited (14% Gemini, 31% Claude left), so it is optional and never blocks a run.
- 21 Dec: at the owner's request the Claude plan is no longer used for Tirion, and Claude Code writes the remaining code directly. Tirion stays the only agent that makes repairs at run time, now on a ChatGPT sign-in.
- Claude Code fixed the live-run fault: a session that stopped on a refused command is no longer discarded. If it changed files, the independent checks judge the change; if not, it is retried with the reason. The repair brief and AGENTS.md now name commands that work in Tirion's sandbox. Two tests reproduce the live failure.

## 21 Dec — SonarQube gate green on main (c12904c)
Claude Code fixed the 11 security issues directly. Paths from the command line are confined to `runs/` and the checkout (`src/crew/paths.ts`). Finding ids are checked before they name a folder. git and gh are launched by absolute path (`src/crew/executable.ts`). `Crew.send` returns `{id, fresh}`. The Sonar URL is trimmed without a regex. Checks: tsc clean; 155 tests pass (lab 68, crew 47, others 40). SonarQube Cloud analysed c12904c: gate OK, 0 open issues, hotspots 100% reviewed. The gate was not changed.

## 21 Dec — interface and morning report
Tirion wrote the server, API, history view, overnight grouping, report and the SVG layout/scene modules under brief 07, and stopped when the Claude quota ran out. Claude Code finished the rest: `ui/index.html`, `ui/style.css`, `ui/history.js` (selection, keyboard, inspector, filters, table, valid-order animation) and `ui/app.js` (eight screens). It also aligned settings with the token-free gate, added `afterimage ui --run` and `afterimage report --run`, and made each night write `report.md`. Tests read `test-fixtures/live-run-2026-12-20`, an unedited copy of live run 1. They cover the API, path traversal, hostile strings, an empty run, report wording when the gate did not run, a broken chain, and the layout. Checked by hand in Chrome against that run: history, selection, valid order, overview, report, overnight; no console errors. Checks: tsc clean, 174 tests pass.

## 21 Dec — first verified repair (run 2026-12-21T02-41-09-947Z)
Tirion now builds through the user's ChatGPT plan (profile `chatgpt`, model `gpt-6-luna`). The first live pass with publishing lost two finished repairs to a `git add` pathspec bug (fixed in 7937bfe). The second pass, from `runs/2026-12-21T02-41-09-947Z`:
- **Paid after cancelled** (`finding-28ebf0bd89ad`): **verified**. Tests passed. The SonarQube gate passed on pull request #2 for the pushed commit. The held-out replay ran 425 histories with no problem.
- **Refunded twice** (`finding-13551eec1b12`): the first fix passed tests and the gate on #3. The held-out replay then found 6 problems in other histories, so the fix was overfitted. Tirion's next two fixes passed tests but failed the gate on new duplicated lines (37% against 3%) because it had copied a test file, so replay did not run again. Ended `gate-failed`.
- **Paid after delivered** (`finding-409313c0b853`): the first fix passed tests and the gate on #1. The held-out replay found 7 problems. The next two fixes passed tests and failed the gate on duplicated new lines (15 lines each in `payments.test.ts` and `shipments.test.ts`). Ended `gate-failed`.

No pull request was merged. Two changes followed. Retry briefs now explain each failing gate condition and name the files with duplicated new lines, from SonarQube's public measures API. Run logs now record the target relative to the checkout; this run's three files that held the absolute path were redacted, as listed in its REDACTIONS.md.

## 21 Dec — Tirion, SonarQube and Omega used more fully
Claude Code added these, each with tests:
- Retries resume the previous Tirion session.
- Each session's transcript is exported as evidence, and its tokens and cost are recorded.
- `tirion secrets scan`, which applies SonarQube's secret rules, runs before every push. A secret in a touched file fails the gate without publishing.
- Omega writes a trace of every tool call.
- An Omega evidence proof receipt is filed for every settled repair.
- The report gains a section counting what each tool did, and the interface gains tool cards, a Tirion session table with transcript links, the secret scan and the receipt.
- The secret scan and session export were checked against the real Tirion 0.5.0: 171 tracked files scanned clean, and a 74 KB transcript with no script.
- The verified run predates these changes, so its report shows no transcripts, scans or receipts. Its files were not changed.
- Checks: tsc clean; lab 68, crew 68, others 54, storefront 9 pass.

## 21 Dec — a harder target, and a flaw in the judge
Claude Code wrote `targets/marketplace`: ten domains, 32 handlers, twelve seeded faults, and handlers that are correct on purpose. The lab confirms all twelve and confirms nothing against the others (`src/lab/marketplace.test.ts`).
- Before using it, each fault was given a reference repair by hand and put through the held-out replay. The replay rejected three correct repairs out of twelve.
- Two rejections were the judge's fault. It called a held-out history a new divergence although it ended exactly as it did before the repair: the fault had added wrong outcomes to the valid ones, so removing it exposed histories the repair never touched. Such a history no longer counts. One that ends differently still does, and the original history is judged as before.
- The third was the scenario's fault: an auction closes on schedule, not because of one bid.
- All twelve reference repairs now pass. They are not in the repository.
- The replay rejections in run 2026-12-21T02-41-09-947Z were read again. They are not explained by this flaw: one repair still refunded twice, and the other appeared only in histories that crash the payment handler, where the event it emits is lost.
- The repair brief now asks for existing test helpers to be reused, because copied tests failed the duplication gate.
- Checks: tsc clean; 217 tests pass.

## 21 Dec — the first six-hour night (runs/night-2026-12-21)
Ran on f908dc4 against `targets/storefront`, 04:49:31 to 10:49:31 UTC. Killed with `taskkill /F /T` at 04:50:11 during a repair and resumed at 04:50:27 from checkpoint 2.
- All three confirmed faults ended `verified`. One needed a second attempt: the held-out replay found 7 problems in the first, and Tirion continued the same session.
- Five suspicious or unconfirmed findings were left for a person. No repair was attempted on them.
- Four Tirion sessions, 4 clean secret scans, 4 passed gates.
- The repairs were done by 04:57. The remaining hours were watching and heartbeats, which is why the harder target was written.
- The auditor could not reach SonarQube twice (05:27 and 10:42) and recorded it as unavailable.
- The published copy leaves out four machine-readable session exports that contain a local user name (its OMISSIONS.md).

## 21 Dec — the repairs together
Claude Code added a last stage to the night: verified repairs are merged onto one branch, put through all four gates again, and the repaired service is explored for faults the first ones hid (`src/crew/combine.ts`). The report has a section for it and the overview a card. Publishing the first night briefly turned main's SonarQube gate red (22.4% duplicated lines): the exported Tirion transcripts share one page template. They are now zipped in the run folder, and the gate's settings were not touched. Checks: tsc clean; 220 tests pass.

## 21 Dec — the combine stage, tried on real branches
A dry run, not published, combined the twelve repairs Tirion had just made in the marketplace night. The first try merged ten: two pairs of repairs had each added a test file of the same name. Both files are now kept. The second try merged all twelve. The tests passed, 9,960 held-out histories held, and exploring the repaired service (3,451 histories) found no confirmed fault, where the original has twelve. SonarQube was not asked. The dry run also showed that a receipt with a skipped check was described as "every check passed". The receipt itself was right; the ledger line now names what did not run.

## 21 Dec — the crew screen in long runs
The marketplace night was the first run long enough for Omega to archive handled handoffs, and the crew screen showed none of them: it read only `mailbox.json`. It now reads Omega's archive and write-ahead files too. For that run it shows 89 handoffs, one for each of the 84 stages, 4 exploration rounds and the map, and all 365 ledger records they cite exist. Checks: tsc clean; 223 tests pass.

## 21 Dec — code we did not write
Claude Code added `targets/stripe-webhooks`: the Stripe webhook of vercel/nextjs-subscription-payments at bdd0813, unmodified (hashes checked in `src/lab/stripeWebhooks.test.ts`), with an in-memory Stripe and Supabase around it.
- The lab confirms four findings, each with a single delayed event: `product.created` or `product.updated` arriving after `product.deleted` brings the row back, and the same for prices. The rule that a canceled subscription stays canceled was exercised and held.
- The rules are stated by our adapter, not by the project. It has not been tried against a real Stripe account, and nobody has reported it to the project.
- A hand-written reference repair, not in the repository, passes the held-out replay for all four. At first it was rejected, and the stand-in was at fault: a deletion that arrived before its row existed left no trace, so the correct end state looked wrong. Another repair, which keeps deleted ids in a module variable, is rejected.
- Repairs may no longer edit any `afterimage.*` file. Before, only the adapter was protected, so a repair could have changed the stand-ins instead of the code.
- SonarQube failed the first version of the pull request, for a class with a `then` method in our stand-in for Supabase. It is now a promise with the query methods added. One issue stays open in Vercel's own file, a slow regular expression, because that code is kept unmodified.
- Tirion has not repaired this target yet.
- Checks: tsc clean; 229 tests pass.

## 21 Dec — a critic
Claude Code added a second agent, the critic (`src/crew/critic.ts`), and a `challenge` step after the held-out replay. It is a separate Tirion session that reads a finished repair and proposes histories to break it. The lab runs them before and after the repair, and only what the lab confirms counts. A confirmed objection goes back to the repairer. The critic cannot approve: a repair it did not review is recorded that way.
It was tried by hand with real Tirion sessions, outside any night, so these results have no ledger:
- **Good repairs:** the twelve verified marketplace repairs of the third night. No objection was confirmed. Of the 80 histories proposed, 76 held and 4 could not run.
- **A plausible wrong repair,** written by hand: it skips duplicate refunds but still pays before saving. All three critics broke it, each time first with a crash between the refund and the save.
- The first brief was too weak. The critic answered with an empty list for good repairs, and once for a bad one, because the brief did not say what `crash-after-effect` does. It now explains each perturbation and asks for at least six histories.
- The older test double called "fixes only the minimal history" turned out not to fix even that one, so it was not used as evidence here.
- Only a finished investigation can now enter the combined branch.
- Checks: tsc clean; 236 tests pass.

## 21 Dec — repairs marked verified without a secret scan
Two nights started at 17:16 UTC (`night-2026-12-21-critic` and `night-2026-12-21-stripe`), the first with the critic. All 16 repairs and both combined branches were marked `verified`, but none of their secret scans had completed. Vercel's `types_db.ts` is UTF-16, which Tirion's scanner cannot read, so it called each whole scan incomplete. The ledger and receipts of those runs say so ("not run: secrets"); the status did not.
- The crew was wrong to publish a branch and verify a repair without a scan. Now nothing is published without one, and the repair stops short of `verified`.
- The scanner names the files it could not read. A scan counts when the change does not touch them, and the record names them. When it does touch them, the change was not scanned.
- The marketplace run's combined branch was scanned again by hand: 265 files read, no secret found, one file unreadable (`types_db.ts`).
- The logs of those two runs were not changed.
- Checks: tsc clean; 239 tests pass.

## 22 Dec — SonarQube Cloud down during the final run
The final run started at 03:47:57 UTC on f4bb0f0, on both targets. At 03:48:15 its marketplace process tree was killed while Tirion was repairing, and it resumed from checkpoint 2 at 03:48:27.
- SonarQube Cloud has reported "Automatic Analysis Degraded" since 02:37 UTC (status.sonarqube.com), with pull request analyses failing. It analysed one of the run's first ten pull requests, about 24 minutes after it was opened.
- So no repair of this run could be verified. Each one passed its tests, secret scan, held-out replay and the critic, and stopped at `replay-passed-gate-unavailable`, as it should.
- The gate now waits 30 minutes for an analysis instead of 10, because analyses can lag well behind a push.
- The run continues as a record. A new final run starts once SonarQube reports the incident resolved.

## 22 Dec — one cause, one repair
In the Vercel runs, four findings got four repairs, though they come from two causes: `product.created` and `product.updated` share one handler line, and so do the two price events. Two repairs then conflicted when they were combined.
- Before a finding goes to Tirion, its minimal history now runs on the branch of each earlier repair that passed its checks. If the rule no longer breaks there, the finding is marked `covered` by that repair. The combined branch replays covered findings as well.
- On the repairs of this morning's Vercel run, the check pairs the four findings exactly: each product repair removes the other product finding, each price repair the other price finding, and nothing else.
- That check found a fault in reproduction. A finding whose history delays an event was retried with a delivery order that leaves that event out, and the lab child crashed instead of saying "not reproduced". The retry is now offered only when its order lists every event.
- Checks: tsc clean; 242 tests pass.

## 22 Dec — the runs during the outage, published
`runs/night-2026-12-22-final-marketplace` and `runs/night-2026-12-22-final-stripe` ran 03:47:57 to 09:47:57 UTC on f4bb0f0, so the repairs there predate the covered check. Both ledgers verify (507 and 219 records). The marketplace run was killed during its first repair and resumed. All 16 repairs stopped at `replay-passed-gate-unavailable`: SonarQube Cloud analysed one of their pull requests, 24 minutes late. Without two verified repairs neither run combined anything. In 16 reviews the critic proposed 131 histories; the lab ran 127, and none broke a repair. The `.atif` session folders were left out and the transcripts zipped, as each run's OMISSIONS.md says.

## 22 Dec — a morning report you can read in ten seconds

The report for the marketplace run was 108 lines. It was honest, but nobody reads 108 lines over breakfast. `report.md` and the UI's report page now open with "Good morning", five plain lines that sum up the sections below: bugs found and how many repairs were verified, repairs that SonarQube never checked (called "not verified", never "passed"), what needs a person, what went wrong and which checks never ran. Every number is counted from the claims below it, and those claims carry ledger hashes. The published Dec 22 reports were left as they were, because committed runs are not regenerated.

## 22 Dec — the final runs, after SonarQube came back

At 14:35 UTC Sonar wrote that newly opened pull requests should be analysed again. Both targets went again at 16:38:53 UTC on main at 4279b36, for six hours. The marketplace run was killed at 16:39:07 with `taskkill /F /T` while Tirion was repairing, and resumed from checkpoint 2 at 16:39:17. The first gate answered 54 seconds after its pull request opened, and the first repair was verified at 16:41:51.

Marketplace: 12 of 12 repairs verified, then combined and verified again together. Vercel's webhook: 4 findings, 2 repairs verified and 2 findings covered by them. The critic reviewed all 14 repairs (102 histories proposed, 99 run) and confirmed no objection.

The most useful moment came from the price repair on Vercel's code. Its first attempt passed its tests and SonarQube's gate, and the held-out replay then found 21 histories it still broke. The verifier sent it back, Tirion continued the same session, and attempt 2 held. The run's `report.md` says nothing went wrong, because that attempt is still recorded as committed. The report now lists any repair a check turned down, from the ledger record that says so. The published `report.md` was written by the run and is left as it was; the interface builds the report fresh and shows it.

Two things the runs do not hide. The two Vercel repairs change the same lines, so only one went onto the combined branch. And three of the five Tirion transcripts on Vercel's code show the local Windows user name in paths, so they were left out of the published copy; `OMISSIONS.md` names them.

## 23 Dec — a merger, a memory, and more of SonarQube

Three gaps the final runs showed, closed in 6f770f8:

- **The conflict on Vercel's code.** The product and price repairs change the same lines of `route.ts`, so git could put only one on the combined branch. Now a repair git cannot apply goes to a third Tirion session, the merger, with both patches. Whatever it produces is checked as part of the whole branch: tests, every included finding's held-out replay, the secret scan and the gate. A merger that changes nothing leaves the repair out, named, as before.
- **Nothing carried from one night to the next.** The 21 held-out histories that sent back the first price repair were known only to that run. Omega memory now keeps a lesson whenever a check sends an attempt back, and whenever a repair holds (which files it changed). Before the next repair of the same target, Omega's in-memory store ranks the book, and the top three go into Tirion's brief, marked as earlier evidence, not instructions. Omega's `FileMemoryStore` locks with symlinks, which Windows refuses without Developer Mode, so the book is our own JSON file and is loaded into Omega's `InMemoryMemoryStore` for each recall. Machine paths are cut from lessons before they are kept.
- **More of SonarQube.** Security hotspots still to review now go back to Tirion with the issues; `/api/hotspots/search` works without a token on a public project. A passing gate also records the new code's measures from `/api/measures/component`, and the report sums them. On PR #97 that read 217 new lines, 0 bugs, 0 vulnerabilities, 0 code smells, 0 hotspots and 0.5% duplication.

Checks: tsc clean; 260 tests pass, including one that runs two nights in a row and finds the first night's SonarQube finding in the second night's brief. SonarQube's gate on main at 6f770f8: OK, with 0 new issues. The one open issue on main is still the regular expression in Vercel's `utils/helpers.ts`, kept as Vercel wrote it.

## 23 Dec — the merger and the memory, on Vercel's code

A one-hour run on 6f770f8, [`runs/night-2026-12-23-merge-stripe`](../runs/night-2026-12-23-merge-stripe), 02:57:42 to 03:57:42 UTC. The work was done in the first 15 minutes; the rest of the hour was heartbeats and reads of main's gate (8, all OK).

- The product repair was verified on attempt 1 (PR #98). Omega memory had no lessons yet (`recalled 0`) and kept one: the repair held and changed `route.ts` and a new test.
- The price repair's brief carried that lesson (`recalled 1`). It was verified on attempt 1 (PR #99). On 22 December the price repair needed two attempts. One run cannot show that the lesson caused the difference, so we do not claim it.
- Both repairs again changed the same lines of `route.ts`. The merger, a Tirion session given both patches, reapplied the price repair. The combined branch passed every repair's regression test, 4 replays over 1,280 held-out histories, the secret scan and the gate (PR #100), and a fresh exploration of 1,290 histories found no fault left.
- SonarQube measured the two repairs' new code at 54 lines, with 0 bugs, 0 vulnerabilities, 0 code smells and 0 hotspots.

Two of the five transcripts show the Windows user name in a file notice, and they were left out; `OMISSIONS.md` names them. The merger's transcript is in the zip.

## 23 Dec — the pull requests decided, and Stripe's own code

- **The pull requests.** The project owner closed the 98 repair pull requests still open, numbered up to #100, without merging them, each with a comment giving the reason: the samples keep their planted faults for later runs, and Vercel's webhook stays as published.
- **Stripe's sync engine.** Five files of `stripe/sync-engine` at b4c5bb2 were vendored byte for byte, and PGlite was installed so the engine's own SQL runs on real Postgres. Tirion wrote the adapter, stand-ins and tests under brief 11 (session `sess_65e9f794a25d9883`). Its first attempt passed its own tests but was rejected in review: the world rewrote the rows it reported, and the stand-in replaced the engine's upsert with SQL of its own. The review is in the brief; the second attempt, in the same session, kept the snapshot to the database's rows. Claude Code then fixed a `sort()` without a comparator in its test, a nested ternary, and the subscription rule's evidence. Checks: tsc clean, 264 tests pass.
- **SonarQube on main.** The engine's destination file brought three reliability issues of Stripe's onto `main`, and the gate there fails since 1a247e4. A `.sonarcloud.properties` ignoring those two rules in that file was tried; automatic analysis does not read it, so it was removed. Neither their code nor the gate was changed. At the project owner's request, the three issues were then marked Accepted on SonarQube Cloud, each with a comment saying they are third-party code kept as published, and the gate on main returned to OK.
- **The run.** [`runs/night-2026-12-23-stripe-sync-engine`](../runs/night-2026-12-23-stripe-sync-engine), 15:01:59 to 16:16:59 UTC. A first start was stopped after its repairer would not change the pinned files; its `OMISSIONS.md` has the details. The run confirmed 4 findings, which Stripe's open issue #364 describes. The price repair was verified (PR #103) and covered the second price finding. Both product repairs were turned down. Ten of the eleven transcripts contain a private path and were left out.

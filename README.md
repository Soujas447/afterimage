# AFTERIMAGE

[![CI](https://github.com/Soujas447/afterimage/actions/workflows/ci.yml/badge.svg)](https://github.com/Soujas447/afterimage/actions/workflows/ci.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Soujas447_afterimage&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Soujas447_afterimage)
[![Bugs](https://sonarcloud.io/api/project_badges/measure?project=Soujas447_afterimage&metric=bugs)](https://sonarcloud.io/summary/overall?id=Soujas447_afterimage)
[![Vulnerabilities](https://sonarcloud.io/api/project_badges/measure?project=Soujas447_afterimage&metric=vulnerabilities)](https://sonarcloud.io/summary/overall?id=Soujas447_afterimage)
[![Duplicated Lines](https://sonarcloud.io/api/project_badges/measure?project=Soujas447_afterimage&metric=duplicated_lines_density)](https://sonarcloud.io/summary/overall?id=Soujas447_afterimage)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Find the bugs that rewrite history.**

Every handler succeeds, nothing throws, and a cancelled order is paid anyway. AFTERIMAGE looks for event histories that leave a service in a state that should never have existed, hands the repair to Tirion, and checks the result through SonarQube and an independent replay. An Omega workflow runs the loop overnight.

Built for WeMakeDevs Night Shift, 20–23 December 2026.

**▶ [Watch the 2:43 demo](https://youtu.be/FYtbQIfa4hM)**, with English subtitles. It shows Tirion building the project, the agents at work, and a live pull-the-plug test. Its transcript is [docs/DEMO.md](docs/DEMO.md).

## Results, from the published runs
Every number below is counted from a run folder in [`runs/`](runs) and can be checked against GitHub and SonarQube Cloud. [`runs/README.md`](runs/README.md) says which run shows what.

| Run (six hours each, 22 Dec, 16:38–22:38 UTC) | Confirmed bugs | Repairs verified | Held-out histories the repairs survived | Critic's attack histories | Pull-the-plug |
|---|---|---|---|---|---|
| [Marketplace](runs/night-2026-12-22-evening-marketplace) (our sample, 12 seeded faults) | 12 | 12 of 12, plus all 12 together on one branch ([PR #97](https://github.com/Soujas447/afterimage/pull/97)) | 9,960 | 83 run, 0 broke a repair | killed in minute 1, resumed from checkpoint 2 |
| [Vercel's Stripe webhook](runs/night-2026-12-22-evening-stripe) (real code, nothing planted) | 4, from 2 causes | 2 verified; the other 2 were fixed by those repairs | 640 | 16 run, 0 broke a repair | — |
| [Vercel's Stripe webhook, again](runs/night-2026-12-23-merge-stripe) (one hour, 23 Dec, with the merger and Omega memory) | 4, from 2 causes | 2 verified, then both together on one branch after a Tirion merger resolved their conflict ([PR #100](https://github.com/Soujas447/afterimage/pull/100)) | 640, then 1,280 on the combined branch | 13 run, 0 broke a repair | — |

"Verified" means all of these passed for the same commit: the target's tests plus a new regression test, Tirion's secret scan, the SonarQube Cloud quality gate on a real pull request, a replay of histories the repairer never saw, and a second Tirion session trying to break the fix. All 19 pull requests from those runs (#82–#100) have a passing SonarQube gate. Nothing was merged: a person decides.

Earlier runs are kept as they happened, including the ones on 22 December where SonarQube Cloud's pull request analysis was down all day ("Automatic Analysis Degraded" on status.sonarqube.com): every repair there passed tests, replay and the critic, and none is marked verified, because the gate never answered.

![The interface's front page for the marketplace run: 12 verified, 0 rejected, 25 for a person, 1 restart, and each repair's checks](docs/img/front-page.png)

## A real bug in real code
[`targets/stripe-webhooks`](targets/stripe-webhooks) is the Stripe webhook from Vercel's [`nextjs-subscription-payments`](https://github.com/vercel/nextjs-subscription-payments) starter, copied unmodified under its MIT license. Stripe's own documentation says, under "Event ordering": "Stripe doesn't guarantee the delivery of events in the order that they're generated." It also warns that an endpoint may receive the same event more than once.

In plain words: you delete a price in Stripe. Stripe sends `price.deleted`, and the webhook removes the price. A `price.updated` sent earlier arrives late, and the webhook writes the price back. Every request is answered 200, nothing is logged as an error, and customers can pick a price that no longer exists. Products behave the same way. AFTERIMAGE found both, reduced each to the shortest history that shows it, and Tirion repaired both causes.

![The minimal history on Vercel's webhook: a late price.created processed after price.deleted brings the price back](docs/img/stripe-history.png)

## False alarms, and how they are kept out
A tool that cries wolf costs more than it saves, so a finding has to earn a repair:

- **Only confirmed findings are repaired.** A finding is confirmed when a history breaks a rule stated in the target, and the lab reproduces it from a seed. When the end state is just different from what the usual order gives, with no rule broken, it is marked "suspicious" or "needs review" and handed to a person. The marketplace run left 13 of those for a person and repaired none of them.
- **One cause, one repair.** On Vercel's code, 4 findings came from 2 causes. Before repairing a finding, the crew checks whether an earlier repair already removes it; 2 of the 4 were closed that way, not repaired twice.
- **A repair that only fixes the example is turned down.** The held-out replay runs histories the repairer never saw. In the Stripe run, the first price repair passed its tests and SonarQube, then the held-out replay found 21 problems in 320 histories: it guarded `price.created` but not a late `price.updated`. It went back to Tirion with that evidence, and the second attempt held.
- **The critic attacks, the lab decides.** A second Tirion session proposes histories meant to break each repair. Only an objection the lab confirms counts.

## Limits
- Two of the three targets are our own samples with seeded faults, and they are labelled as such. Only the Stripe target is code we did not write, and there the rule "deleted stays deleted" is ours, not Vercel's.
- Stripe and the database are in-memory stand-ins. The bugs are found in Vercel's handler logic, not against live Stripe.
- AFTERIMAGE explores event orders, duplicates, delays and crashes between an outside effect and its save. It does not find bugs that need concurrency inside one handler, or real network timing.
- One SonarQube issue remains open on `main`: a regular expression in Vercel's vendored `utils/helpers.ts`. We keep their code as they wrote it.
- Tirion ran on a ChatGPT plan. If a session hits a usage limit, the repair is recorded as deferred and taken up later, not counted as failed; none of the published six-hour runs hit one.

## Why generated histories, not recorded traffic
A log of real traffic only shows the orders that already happened. These bugs live in orders that are rare but allowed, so AFTERIMAGE builds them on purpose: events late, repeated or swapped, the kinds Stripe's documentation warns about. Histories a sender could not produce are skipped and counted: the marketplace run's last round skipped 47 as impossible.

What that buys, on Vercel's code:
- **Normal order is not enough to see the bug.** In the order Stripe sent the events, the handler is correct. Both repaired findings need one event to arrive late, and the first exploration round found them among 1,150 histories. Later rounds ran up to 2,886 histories and found nothing new.
- **Every confirmed finding is reproduced before anyone repairs it.** Each minimal history ran 3 times from its seed and broke the rule 3 times (see `night.log`).

It does not tell you how often a late event happens on a live Stripe account, or what that costs. That needs production data we do not have; see Limits.

## How to check our claims
- **Pull requests and their SonarQube gates:** [PRs #82–#100](https://github.com/Soujas447/afterimage/pulls), and the [SonarQube Cloud project](https://sonarcloud.io/project/overview?id=Soujas447_afterimage). Each repair's `evidence/<finding>/gate.json` names the exact commit SonarQube analysed.
- **The ledger:** `node src/cli.ts verify-ledger --run runs/night-2026-12-22-evening-marketplace` checks the hash chain of every record.
- **Omega proof receipts:** `runs/<run>/proof-receipts.json` ties each repair's checks to one commit and to ledger hashes.
- **Tirion's own transcripts:** zipped in each run folder. Where one is missing, the run's `OMISSIONS.md` says which and why.
- **The interface:** `node src/cli.ts ui --run runs/night-2026-12-22-evening-marketplace`, then open http://127.0.0.1:4173.

## Documents
- [Architecture](docs/ARCHITECTURE.md)
- [Research and prior art](docs/RESEARCH.md)
- [Development log](docs/DEVLOG.md)
- [Judging criteria, with where to check each claim](docs/SCORECARD.md)
- [Demo script and transcript](docs/DEMO.md)

## What it investigates
Two sample services with seeded ordering faults, both labelled as such: [`targets/storefront`](targets/storefront), and the larger [`targets/marketplace`](targets/marketplace) with ten domains, 32 handlers and twelve faults. Some faults show only when a handler crashes between an outside effect and its save, and one is a race between two handlers.

It also investigates code we did not write: [`targets/stripe-webhooks`](targets/stripe-webhooks) is the Stripe webhook of Vercel's archived [`nextjs-subscription-payments`](https://github.com/vercel/nextjs-subscription-payments), copied unmodified under its MIT license. AFTERIMAGE confirms that a late `product.updated` or `price.updated` brings a deleted product or price back into the database, with every request answered 200. No fault was planted there. The rule "deleted stays deleted" is ours, not the project's, and Stripe and the database are in-memory stand-ins. Vercel's five code files are left out of our type check, because their packages are not installed here; their log output is hidden and their retry waits are skipped while an event is delivered. The target's [README](targets/stripe-webhooks/README.md) has the details.

## Run it
Needs Node.js 22.18 or later, git, and for repairs Tirion signed in to a model provider.

    npm install
    npm run check
    npm test

    # One pass: map, explore, investigate each confirmed finding, then stop.
    node src/cli.ts investigate --target targets/storefront --once --run runs/try

    # The night: keep exploring and repairing for six hours.
    node src/cli.ts night --target targets/storefront --hours 6 --run runs/night

    # Pull the plug at any moment, then carry on from the last checkpoint.
    node src/cli.ts resume --run runs/night

    node src/cli.ts verify-ledger --run runs/night    # check the hash chain
    node src/cli.ts report --run runs/night           # write the morning report
    node src/cli.ts ui --run runs/night               # the interface, on http://127.0.0.1:4173

| Variable | Effect |
|---|---|
| `AFTERIMAGE_PUBLISH=1` | Push repair branches and open pull requests (never merged) so SonarQube Cloud judges them. Without it the gate is recorded as not run, and no repair can be `verified`. |
| `AFTERIMAGE_TIRION_PROFILE` | Tirion provider profile for repairs, such as `chatgpt`. |
| `AFTERIMAGE_TIRION`, `AFTERIMAGE_TIRION_PATH` | Where Tirion is, when it is not on `PATH`. |
| `AFTERIMAGE_LESSONS` | Where Omega memory keeps lessons between nights. Default `.afterimage/lessons.json` in the checkout. |
| `SONAR_PROJECT_KEY`, `SONAR_HOST_URL` | The SonarQube Cloud project. Its results are read from the public API, with no token. |

Each run is a folder under `runs/`: `ledger.jsonl` (hash-chained), `state.json`, `mailbox.json` (Omega mailbox), `proof-receipts.json` (Omega receipts), `traces/` (Omega traces), `evidence/<finding>/` (brief, diff, test output, gate result, replay, secret scan, Tirion transcripts) and `report.md`.

## How AFTERIMAGE uses Tirion, SonarQube and Omega
Each of these is part of how the system runs, not just a tool used to build it.

- **Tirion repairs.** Every repair is a headless Tirion session in its own git worktree: workspace access only, network closed, any permission prompt fails, and nine environment variables passed through. A retry resumes the previous session (`--resume`), so Tirion keeps what it learned, and the retry brief says which check failed and why. Each session's tokens and estimated cost go into the ledger, and Tirion's own transcript of it (`sessions export --html`) is saved as evidence and linked from the interface.
- **A second Tirion session attacks each repair.** The critic reads the finished repair and proposes event histories that should break it. The lab runs each one before and after the repair. Only an objection the lab confirms counts, and it goes back to the repairer. The critic can stop a repair but never approve one, and its own edits are thrown away.
- **A third Tirion session merges.** At the end of the night all verified repairs go onto one branch. When git cannot apply one because two repairs changed the same lines, as the product and price repairs in Vercel's webhook did, a Tirion merger session gets both patches and reapplies the repair. The whole branch is then checked again: tests, gate and replay. If the merger changes nothing, the repair is left out and named.
- **SonarQube guards and judges.** Before anything is pushed, `tirion secrets scan` checks the worktree with SonarQube's secret rules. A secret in a file the repair touched fails the gate, and the branch is not published. The repair then goes up as a pull request, and the SonarQube Cloud quality gate on it decides. A failing condition goes back to Tirion as advice, and for duplication the advice names the files, read from SonarQube's measures API. Open issues and security hotspots still to review count as a failure even when the gate passes. For every passing pull request the crew also records SonarQube's measures of the new code (lines, bugs, vulnerabilities, code smells, hotspots, duplication and the three ratings), and the report sums them. At each round the auditor reads `main`'s own gate.
- **Omega runs the night.** Every investigation is an Omega workflow with eight tool steps. A checkpoint is saved before each step, so a killed process resumes where it stopped. Agents hand work over through Omega's file mailbox, and Tirion is launched through Omega's `CommandSubagentRunner` in a `LocalSandbox` that inherits no environment. Omega writes a trace of every tool call (`runs/<run>/traces/`). **Omega memory** keeps lessons across nights: what a check said when it sent an attempt back, and which files a repair that held changed. Before the next repair of the same target, Omega ranks the stored lessons and the three most relevant go into Tirion's brief, marked as earlier evidence, not instructions. Every recall and every new lesson is written to the ledger. Every settled repair gets an Omega evidence proof receipt, with its checks (tests, secret scan, SonarQube gate, held-out replay, and the critic's review) tied to one commit and backed by ledger hashes (`runs/<run>/proof-receipts.json`).

The morning report counts all of this from the run's files: Tirion sessions, tokens and cost, secret scans, gate results, receipts.

## Tools used to build this
- **Tirion** (Sonar's coding agent) wrote the analyser, lab, sample service, Omega crew and SonarQube gate from the briefs in `docs/briefs/`. At run time it is the only agent that changes code: every repair is Tirion's.
- **Claude Code** wrote the research, architecture and briefs, reviews the results, and from 21 December writes code directly. It also assembled the demo video. Commits say which tool wrote them.
- **Kokoro**, an open-weight text-to-speech model run locally, reads the demo video's narration. The video's script is [docs/DEMO.md](docs/DEMO.md).
- **Antigravity (`agy`)** was considered as an independent, read-only reviewer of repairs. It is not wired in, and it wrote no project code.

MIT licensed.

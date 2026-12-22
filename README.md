# AFTERIMAGE

**Find the bugs that rewrite history.**

Every handler succeeds, nothing throws, and a cancelled order is paid anyway. AFTERIMAGE looks for event histories that leave a service in a state that should never have existed, hands the repair to Tirion, and checks the result through SonarQube and an independent replay. An Omega workflow runs the loop overnight.

**Status: built for WeMakeDevs Night Shift, 20–23 December 2026.** The analyser, lab, crew, report and interface work end to end. The first six-hour night is in [`runs/night-2026-12-21`](runs/night-2026-12-21): killed on purpose in its first minute, resumed from a checkpoint, three faults found and all three repairs verified by tests, a secret scan, the SonarQube gate and a held-out replay. The first verified repair came from an earlier pass, [`runs/2026-12-21T02-41-09-947Z`](runs/2026-12-21T02-41-09-947Z). On 22 December two more six-hour runs, with the critic, ran on the marketplace ([`runs/night-2026-12-22-final-marketplace`](runs/night-2026-12-22-final-marketplace), killed and resumed in its first minute) and on Vercel's webhook ([`runs/night-2026-12-22-final-stripe`](runs/night-2026-12-22-final-stripe)). All 16 repairs passed their tests, secret scan, held-out replay and the critic. None is verified: SonarQube Cloud's pull request analysis was down all day (status.sonarqube.com, "Automatic Analysis Degraded"), so the gate never answered, and the crew refused to verify without it. When it recovered that evening, the final runs went again: [`runs/night-2026-12-22-evening-marketplace`](runs/night-2026-12-22-evening-marketplace) verified 12 of 12 repairs, SonarQube gate included, then all 12 together on one branch, and was killed and resumed in its first minute; [`runs/night-2026-12-22-evening-stripe`](runs/night-2026-12-22-evening-stripe) verified both causes of the 4 findings in Vercel's webhook.

- [Architecture](docs/ARCHITECTURE.md)
- [Research and prior art](docs/RESEARCH.md)
- [Development log](docs/DEVLOG.md)
- [Judging criteria, with where to check each claim](docs/SCORECARD.md)
- [Demo script](docs/DEMO.md)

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
| `SONAR_PROJECT_KEY`, `SONAR_HOST_URL` | The SonarQube Cloud project. Its results are read from the public API, with no token. |

Each run is a folder under `runs/`: `ledger.jsonl` (hash-chained), `state.json`, `mailbox.json` (Omega mailbox), `proof-receipts.json` (Omega receipts), `traces/` (Omega traces), `evidence/<finding>/` (brief, diff, test output, gate result, replay, secret scan, Tirion transcripts) and `report.md`.

## How AFTERIMAGE uses Tirion, SonarQube and Omega
Each of these is part of how the system runs, not just a tool used to build it.

- **Tirion repairs.** Every repair is a headless Tirion session in its own git worktree: workspace access only, network closed, any permission prompt fails, and nine environment variables passed through. A retry resumes the previous session (`--resume`), so Tirion keeps what it learned, and the retry brief says which check failed and why. Each session's tokens and estimated cost go into the ledger, and Tirion's own transcript of it (`sessions export --html`) is saved as evidence and linked from the interface.
- **A second Tirion session attacks each repair.** The critic reads the finished repair and proposes event histories that should break it. The lab runs each one before and after the repair. Only an objection the lab confirms counts, and it goes back to the repairer. The critic can stop a repair but never approve one, and its own edits are thrown away.
- **SonarQube guards and judges.** Before anything is pushed, `tirion secrets scan` checks the worktree with SonarQube's secret rules. A secret in a file the repair touched fails the gate, and the branch is not published. The repair then goes up as a pull request, and the SonarQube Cloud quality gate on it decides. A failing condition goes back to Tirion as advice, and for duplication the advice names the files, read from SonarQube's measures API. Open issues the change introduced count as a failure even when the gate passes.
- **Omega runs the night.** Every investigation is an Omega workflow with eight tool steps. A checkpoint is saved before each step, so a killed process resumes where it stopped. Agents hand work over through Omega's file mailbox, and Tirion is launched through Omega's `CommandSubagentRunner` in a `LocalSandbox` that inherits no environment. Omega writes a trace of every tool call (`runs/<run>/traces/`). Every settled repair gets an Omega evidence proof receipt, with its checks (tests, secret scan, SonarQube gate, held-out replay, and the critic's review) tied to one commit and backed by ledger hashes (`runs/<run>/proof-receipts.json`).

The morning report counts all of this from the run's files: Tirion sessions, tokens and cost, secret scans, gate results, receipts.

## Tools used to build this
- **Tirion** (Sonar's coding agent) wrote the analyser, lab, sample service, Omega crew and SonarQube gate from the briefs in `docs/briefs/`. At run time it is the only agent that changes code: every repair is Tirion's.
- **Claude Code** wrote the research, architecture and briefs, reviews the results, and from 21 December writes code directly. Commits say which tool wrote them.
- **Antigravity (`agy`)** was considered as an independent, read-only reviewer of repairs. It is not wired in, and it wrote no project code.

MIT licensed.

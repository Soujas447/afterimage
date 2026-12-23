# What was left out of this run

A 1¼-hour run on 23 December 2026, 15:01:59 to 16:16:59 UTC, on `main` at 1c38480, against `targets/stripe-sync-engine`: five files of Stripe's own sync engine (`stripe/sync-engine` at b4c5bb2), run against real Postgres (PGlite). It closed by itself when its time was up. `verify-ledger` afterwards: 195 records, chain intact.

## An earlier start, stopped
A first start at 14:58:41 UTC on a82ef13 confirmed the same 4 findings, then its first repair ended `no-change`: Tirion found the cause in the engine's destination file, but read the target's README, which said those files are pinned to their original hashes, as a ban on changing them. That start was stopped by hand just after 15:01:11 UTC, its last log line, while Tirion was starting on the second finding; the README was given a "Where a repair goes" section (1c38480), and this run was started. The stopped start is not published. Its repair pull request was never opened.

## Left out
- Ten of the eleven exported transcripts, because each contains the absolute path of the folder the run worked in, which includes a private user name:
  - `evidence/finding-71523b87e5e6/tirion-session-1.html`, `-2.html`, `-3.html`
  - `evidence/finding-6d6c67bd698c/tirion-session-1.html`, `-2.html`, `-3.html`
  - `evidence/finding-ec7b5c246300/tirion-session-1.html`, `-2.html`, `-3.html`, `critic-session-217e87efeea2.html`
- `evidence/finding-71523b87e5e6/tests.txt`, for the same reason: the test output of that repair's last attempt.
- Every `*.html.atif/` folder: Tirion's raw trajectories, which contain the same path.

The one transcript without the path, `evidence/finding-ec7b5c246300/critic-session-d5a04e596341.html`, is in `tirion-transcripts.zip`. Each session's id, outcome and usage stay in its `tirion.json`, and every diff stays in `diff.patch`, in the ledger and on its pull request (#101, #102, #103).

Nothing else was changed or removed.

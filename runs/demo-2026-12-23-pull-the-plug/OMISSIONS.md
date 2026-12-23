# The pull-the-plug run filmed for the demo video

This is a short run, not a night. It ran as `runs/live-demo`, which is the name the terminal shows in the video, and is published here under this name. It was started on 23 December 2026 at 11:00 UTC, on `main` at c786a91, against `targets/marketplace`, to film the pull-the-plug test for the demo video.

What happened, in order (all of it is in `night.log` and `ledger.jsonl`):
1. `night` started. Tirion began the first repair at 11:00:21.
2. 15 seconds later the whole process tree was killed with `taskkill /F /T`.
3. `resume` took over the stale lock, resumed from checkpoint 2 and restarted the repair in a reset worktree at 11:00:42.
4. Tirion finished the repair at 11:01:31, and its commit was recorded.
5. The run was then stopped on purpose, because the film had what it needed. The repair was never tested, gated or replayed, so it is not counted anywhere as verified, and nothing was pushed.
6. `verify-ledger` afterwards: 53 records, chain intact.

`tape.json` is the terminal output with the wall-clock time of each line, written by a small recording script while the run happened. The video plays it back, with the 49 seconds Tirion spent on the repair skipped and marked as skipped.

## Left out
- `mailbox.json` and `state.json`: they contain the absolute path of the folder the run worked in, which includes a private user name.
- `evidence/finding-7a3b0c786f92/tirion-session-1.html.atif/`: Tirion's raw trajectory, which contains the same path.
- `night.lock`: the lock file.

Tirion's transcript of the repair session is in `tirion-transcripts.zip`, as in the other runs.

Nothing else was changed or removed.

# Brief 09: faults found by the first live run
A live run with the real Tirion reached correct edits in all three worktrees and then discarded them. Edit only `src/crew/`, and the "Finish by" line of `AGENTS.md`.

1. `AGENTS.md` and the task in `brief.ts` must give commands that work inside Tirion's sandbox on Windows, where `npm` is blocked: `node node_modules/typescript/bin/tsc --noEmit` and `node --test "<pattern>"`. Say that no other command is needed, and that one which needs approval ends the session.
2. `exit_classification` `permission_fail` is not a verdict on the change. Record it as a fact, with the classification. If the worktree has a change, continue to the independent steps (`test`, `gate`, `replay`), which decide. If it has none, use one of the remaining attempts, and tell Tirion why the last one stopped. Do the same for any other incomplete outcome. Do not loosen `--access` or `--prompt-permission-mode`.
3. Usage was recorded as null although Tirion reports it under `usage.turn` (`input_tokens`, `output_tokens`, `estimated_usd_micros`). Parse it, keep null when it is really absent, and save Tirion's stderr, with secrets masked, as `tirion-<attempt>.log` in the evidence.
4. The test step must run the target's whole test suite plus the type check itself, and record both exit codes.
5. A replay failure sent back to Tirion names the broken rule and the type of disturbance, such as "a crash after an outside effect", but never the exact history. Record in the evidence that the failing history was withheld.
6. Two findings with the same responsible handler are often one fault. Before investigating a queued finding, replay it against each repair already accepted in this run. If the repair removes it, record "resolved by the repair for <finding>" with that replay as evidence, and do not call Tirion.

Add a test for each point using the existing test double.

## 7. A second, independent reviewer
Add a `reviewer` role (`agent:reviewer`) after `replay` and before `settle`: a different coding agent from a different vendor reads the finding, the diff and the test result and answers with JSON `{ "verdict": "agree" | "concerns", "concerns": string[], "notes": string }`. It runs Antigravity's CLI headless and read-only through `CommandSubagentRunner`: `agy --print - --mode plan --output-format json --print-timeout 300s --model <model>`. The executable comes from `AFTERIMAGE_REVIEWER` (default `agy` on PATH), and the model from `AFTERIMAGE_REVIEWER_MODEL` (default `gemini-4-neon-medium`). Parse `status` and `response` from its output; the answer is the JSON inside `response`.
- The review is advice, and it is recorded as a `hypothesis`. It cannot make a repair verified. Concerns are attached to the report and to the pull request description for the person who merges.
- If the reviewer is missing, fails, times out or reports a quota error, record `review: not available` with the reason and carry on. Never wait on it.
- It never edits files. Run it in the worktree with `--mode plan`, and check that the worktree is unchanged afterwards; if it changed, discard the changes and record it.
- Tests use a test double for the reviewer too.

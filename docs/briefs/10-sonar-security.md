# Brief 10: SonarQube security findings on main
The quality gate fails on `new_security_rating` (C). Fix the causes. Do not suppress, mark as safe, or add `NOSONAR`. Re-read the issue list in your own words in the final answer, one line each, with what you changed.

- **S8707 path traversal**, `ledger.ts:163`, `night.ts:83,102,107,427`, `testdouble.ts:92,98`, `worktree.ts:11`. Paths built from command-line arguments (`--run`, `--target`) and from run data are used for reads and writes. Add `src/crew/paths.ts`: `confine(root, candidate)` resolves the candidate against an allowed root with `path.resolve`, rejects anything whose relative path from the root starts with `..` or is absolute, and rejects symbolic links that lead outside. The CLI confines `--run` to `<project>/runs` and `--target` to the project directory. Identifiers used as file names (investigation ids, attempt numbers) must match `^[a-z0-9-]+$` before use. Pass only confined paths to `fs`.
- **S3516** `mailbox.ts:50`: a function always returns the same value. Make its return value mean something, or make it return nothing.
- **S8786** `gate.ts:68`: a regular expression with super-linear backtracking. Replace it with a linear one or with plain string parsing.
- **S4036** `worktree.ts:11`: the `PATH` given to child processes. Build it from the directories of the resolved `git`, `node` and `gh` executables plus the system directory, not from the inherited `PATH`.

Tests: `confine` refuses `..`, absolute paths, and a symlink out of the root; the CLI refuses `--run ../x`; ids with a path separator are refused.

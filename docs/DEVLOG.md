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

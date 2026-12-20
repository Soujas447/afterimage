# Development log

## 2026-12-20
- Read the official rules. Rule 3: the project must be built with Tirion as the main tool, and other AI tools must be disclosed. Claude Code therefore plans, briefs and reviews; Tirion writes the code.
- Installed Tirion 0.5.0.983 and connected it to a Claude Pro plan. Smoke test: it found and fixed a seeded bug headlessly and ran the test.
- Spiked Omega 1.8.3 on Windows: supervised Tirion through `CommandSubagentRunner`, and resumed a SIGKILLed workflow without repeating its finished step. Omega documents subagents as untested on Windows, so this needed checking.
- SonarQube Cloud's free plan analyses branch work only as pull requests into main, so the repair gate uses pull requests. It needs a public repo and a token, which do not exist yet.
- Brief 01 built by Tirion. Its sandbox refused `npm install`, so dependencies are installed outside Tirion and its network stays closed.
- Briefs 02 to 04 built by Tirion in parallel: 76 tests pass. First blind run of the analyser and lab on the storefront took about one second. It confirmed a cancelled order becoming paid in a *legal* ordering, a double refund, and a delivered order reverting to paid, which we had not planned.
- The same run showed three trust problems, now brief 06: impossible histories reported as suspicious, an inferred effect name that never matched the adapter's, and no way to crash inside a handler.

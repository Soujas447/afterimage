# AFTERIMAGE

**Find the bugs that rewrite history.**

Every handler succeeds, nothing throws, and a cancelled order is paid anyway. AFTERIMAGE looks for event histories that leave a service in a state that should never have existed, hands the repair to Tirion, and checks the result through SonarQube and an independent replay. An Omega workflow runs the loop overnight.

**Status: early build, started 20 December 2026 for WeMakeDevs Night Shift.** The shared contract is written and tested. The analyser, lab, crew and interface are in progress. No overnight run has happened yet.

- [Architecture](docs/ARCHITECTURE.md)
- [Research and prior art](docs/RESEARCH.md)
- [Development log](docs/DEVLOG.md)

## Develop
Needs Node.js 22.18 or later.

    npm install
    npm run check
    npm test

## Tools used to build this
- **Tirion** writes the code, from the briefs in `docs/briefs/`.
- **Claude Code** wrote the research, architecture and briefs, and reviews the results.

MIT licensed.

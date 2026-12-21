# Building AFTERIMAGE
Read `docs/ARCHITECTURE.md` before changing anything. `src/model/types.ts` is the contract: do not change it unless the brief says so.

- TypeScript, ESM, run directly by Node 22.18+ type stripping. Erasable syntax only: no enums, namespaces or parameter properties. Relative imports end in `.ts`. No build step.
- Tests use `node:test`, beside the code as `*.test.ts`. Assert behaviour. Never weaken or delete a test to make it pass.
- Deterministic code must not read the clock or use `Math.random`. Inject a clock or a seed.
- Must work on Windows: `node:path`, no shell strings, spawn with an argument array.
- Small functions, cognitive complexity under 15, no `any`, no dead code, no duplicated blocks. The SonarQube quality gate must pass honestly.
- Never invent results, log lines, scores or timestamps. If something was not run, record that it was not run.
- Stay inside the files your brief names. Do not commit.
- Finish by running `node node_modules/typescript/bin/tsc --noEmit` and `node --test` on the tests you touched, and report failures as they are. `npm` is blocked inside Tirion's sandbox.

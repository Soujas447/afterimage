# Research: what exists, and what AFTERIMAGE adds

Sources were opened or searched on 2026-12-20. Items marked (search) were read as search extracts, not in full.

## 1. The problem
Brokers and webhook providers commonly deliver at least once and do not promise order. Stripe says it does not guarantee delivery in generation order, and its events can arrive more than once ([Stripe blog](https://stripe.com/blog/webhooks), search). Every handler can therefore succeed while the combined history is impossible: a cancelled order that becomes paid, or a refund issued twice. Nothing throws, so nothing alerts.

## 2. Established research
| Work | What it established |
|---|---|
| [Oathkeeper, OSDI '22](https://www.usenix.org/conference/osdi22/presentation/lou-demystifying) (search) | Studied 109 silent semantic failures in nine systems; infers semantic rules from past failures' regression tests and checks them at runtime |
| [T2C, OSDI '25](https://www.usenix.org/conference/osdi25/presentation/lou) | Turns existing tests into runtime semantic checkers; they detect 15 of 20 reproduced silent failures across four systems |
| [SAMC, OSDI '14](https://usenix.org/conference/osdi14/technical-sessions/presentation/leesatapornwongsa) (search) | Implementation-level model checking that reorders messages, crashes and reboots, pruned with semantic knowledge |
| [Elle](https://arxiv.org/abs/2003.10554) (search) | Infers isolation anomalies from observed database histories through a dependency graph |
| [Are "Solved Issues" in SWE-bench Really Solved Correctly?](https://arxiv.org/abs/2503.15223) (search) | Patches that pass the available tests can still be wrong |

## 3. Existing tools
- **Deterministic simulation** ([FoundationDB lineage, Antithesis](https://antithesis.com/docs/resources/deterministic_simulation_testing/)): replays whole systems under reordering, duplication and faults.
- **Property-based schedulers** ([fast-check](https://fast-check.dev/docs/advanced/race-conditions)): explore async interleavings against properties the developer writes.
- **Static analysis** (SonarQube): finds code-level defects, not history-level contradictions.

## 4. What they already solve
Reordering, duplicating and crash-testing messages is **not new**, and neither is inferring semantic rules. Fault exploration, deterministic replay and test-derived checkers are established techniques that AFTERIMAGE builds on.

## 5. Where they stop, for an ordinary application team
- Simulation needs the system to run under a simulator, and someone to write the properties.
- Runtime checkers report a violation after it happens, and leave the fix to people.
- Property-based tests explore only what somebody thought to model.
- LLM repair tends to be judged by the same tests the model could see.

## 6. The gap
A small event-driven codebase, no hand-written properties, and nobody awake: find the history that breaks it, prove it, fix it, and prove the fix with evidence the fixer never saw.

## 7. Our mechanism
1. **Two independent oracles.** The *history oracle* runs every causally valid, exactly-once ordering of a normal scenario and records the outcomes. A perturbed history ending anywhere else has diverged, with no hand-written rule needed. The *transition oracle* checks state-machine invariants mined from source, with evidence and confidence. A finding is `confirmed` only when a trusted invariant breaks reproducibly; divergence alone is `suspicious`.
2. **Minimal contradictions.** Failing histories are reduced until removing any perturbation makes the failure vanish.
3. **Held-out verification.** Tirion gets one minimal history. The repair is judged on the whole explored neighbourhood, including histories it was not shown, which targets the overfitting problem above.
4. **Two separate gates.** SonarQube judges the code; replay judges the behaviour. Neither substitutes for the other.

## 8. Why the combination matters
Our claim is the closed loop, not the parts: contradiction to minimal history to delegated repair to two independent gates, durable across a crash. We have not surveyed every product and do not claim to be first.

## Limits we state openly
Exploration is bounded, so silence is not proof of correctness. Targets must expose a small adapter. The history oracle cannot see a bug present in *every* valid ordering; only the transition oracle can.

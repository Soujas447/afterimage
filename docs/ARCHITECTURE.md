# Architecture

## Constraints that shaped it
- The model behind Tirion is a metered plan. Discovery, replay, minimisation and verification are therefore deterministic code. A model is used only for repair.
- Omega persists a checkpoint after each superstep; the step in flight when a process dies runs again. Every step must be idempotent.
- Omega documents subagents as untested on Windows. We spiked supervised Tirion and SIGKILL-then-resume on Windows 11 with Omega 1.8.3 before designing around them; both worked.

## Layout
| Path | Role |
|---|---|
| `src/model/` | Shared types. The contract between everything else |
| `src/cartographer/` | Static analysis (TypeScript compiler API): handlers, emits, state writes, guards, effects, candidate invariants |
| `src/lab/` | Deterministic execution, causal order, perturbation, oracles, minimiser |
| `src/crew/` | Omega workflow, roles, mailbox handoffs, Tirion worker, Sonar gate, ledger, checkpoints |
| `src/report/`, `src/server/`, `ui/` | Morning report, read-only API, interface |
| `targets/` | Repositories under investigation |

## Target adapter
A target supplies `afterimage.target.ts`: `createWorld()` plus normal `scenarios`. Scenarios describe ordinary business flows only. They never name a fault.

## Histories
Creation, delivery and processing order are recorded separately. Causality comes only from `causationIds`, never from timestamps; edges are tagged `observed` (an identifier) or `inferred` (static emit analysis).

Perturbations: `duplicate`, `delay`, `reorder`, `crash-before-ack` (handler state persisted, acknowledgement lost, event redelivered).

## Verdicts
| Verdict | Requires |
|---|---|
| `confirmed` | Trusted invariant broken, reproduced 3/3 |
| `suspicious` | Final state outside every valid outcome, no trusted invariant broken |
| `needs-review` | Only a low-confidence inferred invariant broken, or valid orderings disagree with each other |

Trusted means developer-stated, or inferred from at least two independent kinds of evidence.

## Investigation lifecycle (one Omega workflow per investigation)
`reproduce -> diagnose -> delegate(Tirion, own git worktree) -> tests -> sonar gate -> held-out replay -> settle`

Repair states: `proposed -> applied -> tests-passed -> gate-passed -> verified`. A missing Sonar configuration yields `gate-unavailable`, which can never become `verified`. Repairs stay on branches; a person merges.

## Evidence
Append-only `ledger.jsonl`, each record hash-chained to the previous one, real clock times only. Every record is tagged `fact`, `inference`, `hypothesis` or `verdict`.

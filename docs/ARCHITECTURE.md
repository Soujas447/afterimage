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
`reproduce -> diagnose -> delegate(Tirion, own git worktree) -> tests -> sonar gate -> held-out replay -> challenge -> settle`

Repair states: `proposed -> applied -> tests-passed -> gate-passed -> verified`. A missing Sonar configuration yields `gate-unavailable`, which can never become `verified`. Repairs stay on branches; a person merges.

Before a finding goes to Tirion, its minimal history is run on the branch of every earlier repair of the run that passed its checks. If one of them no longer breaks the rule, the finding is marked `covered` by that repair and is not repaired again. The combined branch replays covered findings too.

Each run has its own branches and worktrees, `afterimage/<run>/<finding>`, because finding ids repeat from run to run and a later run must never push over an earlier pull request.

## The crew
Eight agents hand work to each other through Omega's file mailbox (`FileAgentMailboxStore`). The receiving agent claims each handoff and acknowledges it with the ledger hashes behind its answer: cartographer → analyst → experimenter → investigator → analyst → repairer → verifier → critic → auditor. The repairer and the critic are separate Tirion sessions, run headlessly through Omega's `CommandSubagentRunner` in a `LocalSandbox` that inherits no environment.

## Gates around a repair
1. Tests: the target's whole suite, which must include a new regression test.
2. Secret scan: `tirion secrets scan`, with SonarQube's secret rules, on the worktree before any push. A secret in a touched file fails the gate, and nothing is published.
3. SonarQube Cloud quality gate on the pull request, for the exact pushed commit. Open issues and security hotspots still to review that the change introduced also fail. A passing gate also records the new code's measures (`/api/measures/component`).
4. Held-out replay: histories Tirion never saw must keep every invariant and agree with the baseline. A held-out history that ends exactly as it did before the repair is not counted as a new divergence.
5. Critic (`src/crew/critic.ts`): a second Tirion session reads the repair and proposes up to 12 histories of one to four perturbations. Its answer is untrusted text: only histories made of the scenario's own events are kept. The lab judges them as the replay does. A confirmed objection fails the repair (`objection-upheld`) and goes back to Tirion in full. If the critic does not answer, or proposes nothing that can run, the record says so. That does not block the repair, because the critic never counts as approval. The worktree is reset to the repair before and after the session.

A failure goes back to Tirion as evidence, in the same session (`--resume`), up to three attempts. The auditor also reads main's own gate every round.

## The repairs together
Repairs that hold alone can still disagree, and one fault can hide behind another. When the queue is empty and at least two repairs are verified, the verifier merges them onto one branch, `afterimage/<run>/combined` (`src/crew/combine.ts`). When two repairs add a test file of the same name, both files are kept, one renamed. A repair that conflicts in any other way goes to a merger, a Tirion session given both patches (`src/crew/merger.ts`); protected `afterimage.*` files are put back after it. If it changes nothing, the repair is left out and named. The branch then faces the same four gates: the whole test suite, every included finding's own held-out replay, the secret scan and the SonarQube gate. It is published only if tests and replay pass. Last, the repaired service is explored again, and a confirmed fault the original did not show is recorded and left for a person. The result is one pull request, never merged by the crew. A new verified repair makes a new combination.

## Memory
Omega memory keeps lessons in a book outside the run (`AFTERIMAGE_LESSONS`, `src/crew/lessons.ts`): what a check said when it sent an attempt back, and which files a repair that held changed, each scoped to its target. At diagnosis the book is loaded into Omega's `InMemoryMemoryStore`, which ranks it for the finding, and the top three lessons go into the brief as earlier evidence, not instructions (`evidence/<finding>/lessons.md`). Machine paths are cut from lessons. Each recall and each new lesson is a ledger record.

## Proof
Every settled repair gets an Omega evidence proof receipt (`proof-receipts.json`). It holds the checks, tied to one commit, plus the ledger hashes and evidence files behind them. Omega traces every tool call (`traces/`).

## Evidence
Append-only `ledger.jsonl`, each record hash-chained to the previous one, real clock times only. Every record is tagged `fact`, `inference`, `hypothesis` or `verdict`.

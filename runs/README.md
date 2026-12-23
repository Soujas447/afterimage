# The runs, and which to read first

Every folder here is a real run, published as the crew wrote it. Nothing in a run folder was edited. Where files were left out for privacy, the folder's `OMISSIONS.md` (or `REDACTIONS.md` for the first run) says which ones and why. Check any of them with `node src/cli.ts verify-ledger --run runs/<folder>`.

## Start here
| Folder | Target | Length | What it shows |
|---|---|---|---|
| [`night-2026-12-22-evening-marketplace`](night-2026-12-22-evening-marketplace) | our marketplace sample | 6 h | 12 of 12 repairs verified, all 12 together on one branch (PR #97), killed mid-repair and resumed from a checkpoint. 531 records. |
| [`night-2026-12-22-evening-stripe`](night-2026-12-22-evening-stripe) | Vercel's Stripe webhook | 6 h | 4 findings from 2 causes, both causes repaired. A price repair turned down by the held-out replay and fixed on attempt 2. The two repairs conflicted, so only one reached the combined branch. 171 records. |
| [`night-2026-12-23-merge-stripe`](night-2026-12-23-merge-stripe) | Vercel's Stripe webhook | 1 h | The same conflict resolved by a Tirion merger session, both repairs on one branch (PR #100), and Omega memory recalling a lesson into a repair brief. 127 records. |
| [`night-2026-12-23-stripe-sync-engine`](night-2026-12-23-stripe-sync-engine) | Stripe's own sync engine, on real Postgres | 1¼ h | 4 findings from the cause Stripe's open issue #364 describes. The price repair verified (PR #103) and covering the second price finding; both product repairs turned down, by the gate and by the replay. 195 records. Its `OMISSIONS.md` names the transcripts left out and an earlier start that was stopped. |
| [`demo-2026-12-23-pull-the-plug`](demo-2026-12-23-pull-the-plug) | our marketplace sample | 2 min | The pull-the-plug test filmed for the demo video: killed 15 seconds into a Tirion repair, resumed from checkpoint 2, repair finished, then stopped on purpose. 53 records. Its `OMISSIONS.md` says exactly what happened. |

## Earlier runs, kept as history
| Folder | Target | What it shows |
|---|---|---|
| [`2026-12-21T02-41-09-947Z`](2026-12-21T02-41-09-947Z) | storefront sample | The first verified repair (PR #2). It also keeps an overfitted repair the replay caught, and copied tests SonarQube failed for duplication. Started before the secret-scan rule was enforced. |
| [`night-2026-12-21`](night-2026-12-21) | storefront sample | The first six-hour night: 3 faults, 3 repairs verified, the first pull-the-plug test. |
| [`night-2026-12-22-final-marketplace`](night-2026-12-22-final-marketplace), [`night-2026-12-22-final-stripe`](night-2026-12-22-final-stripe) | both | Six hours each during SonarQube Cloud's pull request analysis outage. All 16 repairs passed tests, secret scan, replay and the critic, and none is marked verified, because the gate never answered. |

## Two things to know when reading them
- **Reports are not regenerated.** Each `report.md` is what the run wrote when it closed. The report has improved since: for example, `night-2026-12-22-evening-stripe/report.md` says nothing went wrong, although its ledger records the price repair's first attempt failing the replay. Today's report lists that, and the interface builds the report fresh (`node src/cli.ts ui --run runs/<folder>`).
- **A person decided every pull request.** The crew never merges: it opens a pull request for each repair and leaves it for a person. On 23 December the project owner closed the 98 repair pull requests still open without merging them, because the code they repair must stay as it is: our samples keep their planted faults for later runs, and Vercel's webhook stays byte for byte as published. Each closed pull request keeps its diff, its checks and its SonarQube gate result, and a comment saying why it was closed.

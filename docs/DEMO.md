# Demo: script, screens and transcript (under 3 minutes)

The narration below is the transcript: the video says these words and nothing else. Subtitles with the same words and times are in [`demo.srt`](demo.srt), to burn into the video or upload beside it. Every number is from a published run folder; where each comes from is in the last column.

| Time | Screen | Narration | Source |
|---|---|---|---|
| 0:00 | README, the Vercel paragraph | Stripe says webhook events can arrive out of order. Here is what that does to real code. You delete a price. A late update arrives, and the webhook writes the price back. Every request returns 200. No error anywhere. | `targets/stripe-webhooks`, Stripe's "Event ordering" section |
| 0:20 | Interface, Front page | AFTERIMAGE finds bugs like this. It replays thousands of event orders, duplicates and crashes against a service, and keeps the shortest history that breaks a rule. | any run, `ui` command |
| 0:35 | Investigation, the history drawing | This is that history. The red delivery is the late update. Beside it, the order the events should have had. | `runs/night-2026-12-22-evening-stripe` |
| 0:50 | Repair attempts | Tirion, Sonar's coding agent, writes the fix. The first fix passed its tests and SonarQube. Then the replay ran 320 histories Tirion had never seen, and 21 still broke. The fix went back to Tirion with that evidence. The second attempt held. | ledger of the Stripe run |
| 1:15 | SonarQube panel, then GitHub pull request | Every fix goes up as a real pull request. SonarQube Cloud's quality gate must pass for that exact commit. Tirion's secret scan runs before anything is pushed. Nothing is ever merged: a person decides. | PRs #82–#97 |
| 1:35 | Critic section | Then a second Tirion session attacks the fix. It proposes histories meant to break it, and the lab runs them. Across both runs, 99 attack histories ran. None broke a repair. | both evening runs |
| 1:50 | Terminal: kill, then resume; Overnight screen | The night runs on Omega. Here I kill the process in the middle of a repair. Resume picks up from the last checkpoint, and the ledger's hash chain is still intact. | marketplace run, checkpoint 2 |
| 2:10 | Front page, all repairs together | At the end, every verified fix goes onto one branch and is checked again as a whole. When two fixes touch the same lines, a third Tirion session merges them. | combined pull requests |
| 2:25 | Report, Good morning box | In the morning there is a short report. On our marketplace sample: 12 bugs, 12 verified. On Vercel's code: 4 findings from 2 causes, both fixed. It also lists what went wrong, and the 13 odd results it would not repair without a person. | `report.md` of both runs |
| 2:45 | README, How to check our claims | Every claim links to its evidence. AFTERIMAGE. Find the bugs that rewrite history. | README |

## Recording notes
- Keep to these words. Do not add numbers that are not in the table.
- Show the real interface on the published runs: `node src/cli.ts ui --run runs/night-2026-12-22-evening-stripe` and `--run runs/night-2026-12-22-evening-marketplace --port 4174`.
- The kill and resume at 1:50 is a real one, recorded live. Do not cut between the kill and the resume.

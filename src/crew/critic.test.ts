import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { MAX_CHALLENGES, parseChallenges } from "./critic.ts";
import { runInvestigation } from "./investigation.ts";
import type { InvestigationResult } from "./investigation.ts";
import type { ScenarioOutline } from "./lab.ts";
import { TestDoubleRepairer, createFixture, fixtureDeps } from "./testdouble.ts";
import type { DoubleMode } from "./testdouble.ts";
import type { Repairer, RepairResult } from "./tirion.ts";
import type { InvestigationState } from "./types.ts";
import { headRevision } from "./worktree.ts";

const SCENARIOS: ScenarioOutline[] = [
  { id: "s", events: [{ id: "a", type: "made", effects: 1 }, { id: "b", type: "paid", effects: 0 }] },
];
const history = (perturbations: unknown[], scenarioId = "s") => ({ scenarioId, reason: "r", perturbations });
const CRASH = { type: "crash-before-ack", eventId: "a" };

test("histories are read from the end of the answer, and anything unknown is rejected", () => {
  const good = history([{ type: "delay", eventId: "a", afterEventId: "b" }, { type: "crash-after-effect", eventId: "a", effectIndex: 1 }]);
  const bad = [
    history([CRASH], "another scenario"),
    history([{ type: "delay", eventId: "a", afterEventId: "zzz" }]),
    history([CRASH, { type: "drop-table", eventId: "a" }]),
    history([{ type: "crash-after-effect", eventId: "a", effectIndex: -1 }]),
    history([CRASH, CRASH, CRASH, CRASH, CRASH]),
    history([]),
    "text",
  ];
  const parsed = parseChallenges(`The map [a] is never saved.\n\`\`\`json\n${JSON.stringify([good, ...bad])}\n\`\`\``, SCENARIOS);
  assert.deepEqual(parsed?.challenges.map((item) => item.candidate.perturbations), [good.perturbations]);
  assert.equal(parsed?.rejected, bad.length);
});

test("an empty list is an answer, prose is not, and a long list is cut", () => {
  assert.deepEqual(parseChallenges("Nothing to object to. []", SCENARIOS), { challenges: [], rejected: 0 });
  assert.equal(parseChallenges("The repair looks right to me.", SCENARIOS), null);
  const many = Array.from({ length: MAX_CHALLENGES + 3 }, () => history([CRASH]));
  assert.equal(parseChallenges(JSON.stringify(many), SCENARIOS)?.challenges.length, MAX_CHALLENGES);
});

const DONE: RepairResult = { status: "completed", sessionId: "critic", outcome: "completed", exitClassification: "", finalText: "", usage: null, exitCode: 0 };

/** The storefront's double-refund repair, reviewed by a critic that gives `answer` each time. TEST DOUBLE. */
async function review(answer: (brief: string) => Partial<RepairResult>, mode: DoubleMode = "fixes-the-cause", replayBudget = 120) {
  const root = mkdtempSync(path.join(os.tmpdir(), "critic-"));
  const finding = await createFixture(root);
  const double = new TestDoubleRepairer(mode);
  const tasks: string[] = [];
  const repairer: Repairer = {
    repair: (request) => {
      tasks.push(request.task);
      return double.repair(request);
    },
  };
  const sabotaged: string[] = [];
  const critic: Repairer = {
    repair: async ({ task, worktree }) => {
      const file = path.join(worktree, "targets", "storefront", "sabotage.ts");
      writeFileSync(file, "export {};\n");
      sabotaged.push(file);
      return { ...DONE, ...answer(task) };
    },
  };
  const deps = { ...(await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")))), critic, replayBudget };
  const result: InvestigationResult = await runInvestigation(deps, finding);
  const inv: InvestigationState | undefined = deps.store.state.investigations[finding.id];
  return { root, result, inv, tasks, sabotaged };
}

test("a history that holds is recorded, edits by the critic are thrown away, and nothing is approved by it", async () => {
  const { root, result, inv, sabotaged } = await review((brief) => {
    const [, scenarioId, eventId] = /- scenario `([^`]+)`[^\n]*\n {2}- `([^`]+)`/.exec(brief) ?? [];
    return { finalText: JSON.stringify([{ scenarioId, reason: "a crash repeats it", perturbations: [{ type: "crash-before-ack", eventId }] }]) };
  });
  assert.equal(inv?.results.challenge?.summary, "1 histories proposed by the critic held");
  assert.equal(result.repair, "replay-passed-gate-unavailable", "the gate did not run, and the critic cannot make up for it");
  assert.ok(sabotaged.length === 1 && sabotaged.every((file) => !existsSync(file)));
  assert.match(readFileSync(path.join(root, "run", "ledger.jsonl"), "utf8"), /proposed 1 histories; the lab ran 1 and confirmed 0 objections/);
});

test("a critic that is out of quota, or gives no histories, blocks nothing and is not called a pass", async () => {
  const { result, inv, tasks } = await review(() => ({ status: "deferred", outcome: "usage limit" }));
  assert.equal(tasks.length, 1);
  assert.equal(inv?.results.challenge?.status, "unavailable");
  assert.equal(result.repair, "replay-passed-gate-unavailable");
});

test("an objection the lab confirms goes back to the repairer and keeps the repair from passing", async () => {
  const objection = (brief: string) => {
    const [, scenarioId, eventId] = /- scenario `(order-refunded)`[\s\S]*?- `([^`]+)` \(refund\.requested/.exec(brief) ?? [];
    return { finalText: JSON.stringify([{ scenarioId, reason: "the crash comes before the save", perturbations: [{ type: "crash-after-effect", eventId, effectIndex: 1 }] }]) };
  };
  const { result, inv, tasks } = await review(objection, "fixes-only-duplicates", 1);
  assert.equal(inv?.results.replay?.status, "passed", "a held-out set this small misses the flaw");
  assert.equal(result.repair, "objection-upheld");
  assert.match(tasks[1] ?? "", /The previous attempt failed at: challenge/);
  assert.match(tasks[1] ?? "", /the crash comes before the save\n {2}the lab found: this history still breaks refund-once-per-order/);
});

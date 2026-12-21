import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readRun } from "../report/run.ts";
import { crewView } from "./crew.ts";

const RUN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "runs", "2026-12-21T02-41-09-947Z");

test("the verified run's handoffs are read in order and every cited hash is in its ledger", () => {
  const run = readRun(RUN);
  const view = crewView(RUN, run.records);
  assert.equal(view.handoffs.length, 23);
  assert.deepEqual(view.handoffs[0], { ...view.handoffs[0], sequence: 1, subject: "night", stage: "map", from: "cartographer", to: "analyst" });
  const test = view.handoffs.find((handoff) => handoff.thread === "finding-409313c0b853:test");
  assert.equal(test?.to, "verifier");
  assert.equal(test?.answer, "all tests passed");
  for (const handoff of view.handoffs) assert.equal(handoff.refsFound, handoff.refs, handoff.thread);
  assert.ok(view.roles.every((role) => role.sent + role.handled > 0), JSON.stringify(view.roles));
});

test("a cited hash that is not in the ledger is counted as missing", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "crew-view-"));
  const delivery = { sequence: 1, threadId: "f:test", status: "acknowledged", message: { from: { name: "repairer" }, to: { name: "verifier" }, content: "c" }, acknowledgement: { at: "t", summary: "s", evidenceRefs: ["nope"] } };
  writeFileSync(path.join(dir, "mailbox.json"), JSON.stringify({ sessions: [], deliveries: [delivery] }));
  const view = crewView(dir, []);
  assert.equal(view.handoffs[0]?.refs, 1);
  assert.equal(view.handoffs[0]?.refsFound, 0);
});

test("a run without a mailbox shows no handoffs", () => {
  assert.equal(crewView(mkdtempSync(path.join(os.tmpdir(), "crew-none-")), []).handoffs.length, 0);
});

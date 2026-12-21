import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Crew } from "../crew/mailbox.ts";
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

test("a long run's handoffs are all shown, though Omega has archived most of them", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "crew-long-"));
  const crew = new Crew(path.join(dir, "mailbox.json"), "long", () => new Date("2026-01-01T00:00:00.000Z"));
  await crew.open("a long night");
  const total = 90;
  for (let n = 0; n < total; n++) {
    const { id } = await crew.send({ investigationId: `finding-${n}`, stage: "test", from: "repairer", to: "verifier", content: "check it" });
    await crew.claim(id, "verifier");
    await crew.acknowledge(id, "verifier", "checked", []);
  }
  assert.ok(existsSync(path.join(dir, "mailbox.json.archive.jsonl")), "the run is long enough for Omega to archive");

  const view = crewView(dir, []);
  assert.equal(view.handoffs.length, total);
  assert.ok(view.handoffs.every((handoff) => handoff.answer === "checked"));
  assert.equal(view.roles.find((role) => role.name === "verifier")?.handled, total);
});

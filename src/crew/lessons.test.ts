import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { keepLesson, lessonsSection, readLessons, recallLessons, shortSummary, withoutMachinePaths } from "./lessons.ts";
import type { NewLesson } from "./lessons.ts";

function inBook(body: (file: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "afterimage-lessons-"));
    try {
      await body(path.join(dir, "nested", "lessons.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

const lesson = (overrides: Partial<NewLesson>): NewLesson => ({
  target: "targets/stripe-webhooks",
  run: "runs/night-a",
  finding: "f1",
  title: "a delayed price.updated brings back a deleted price",
  text: "replay sent attempt 1 back: 21 held-out histories still broke the rule",
  tags: ["replay", "price.updated"],
  importance: 0.7,
  learnedAt: "2026-12-22T20:00:00.000Z",
  ...overrides,
});

test("a lesson is kept once, in a book created where it is first needed", inBook(async (file) => {
  const first = keepLesson(file, lesson({}));
  const again = keepLesson(file, lesson({ learnedAt: "2026-12-23T01:00:00.000Z" }));
  assert.equal(first.added, true);
  assert.equal(again.added, false);
  assert.equal(again.lesson.id, first.lesson.id);
  assert.deepEqual(readLessons(file).map((kept) => kept.id), [first.lesson.id]);
}));

test("recall ranks the target's own lessons with Omega and never shows another target's", inBook(async (file) => {
  keepLesson(file, lesson({}));
  keepLesson(file, lesson({ finding: "f2", title: "a refund is paid twice", text: "tests sent attempt 1 back: refund idempotency", tags: ["tests"], importance: 0.5 }));
  keepLesson(file, lesson({ target: "targets/marketplace", finding: "f3", title: "a deleted price comes back in the marketplace" }));
  const recalled = await recallLessons(file, "targets/stripe-webhooks", "a delayed product.updated brings back a deleted product", 5);
  assert.deepEqual(recalled.map(({ lesson: kept }) => kept.finding), ["f1", "f2"]);
  assert.ok((recalled[0]?.score ?? 0) > (recalled[1]?.score ?? 0));
  assert.deepEqual(await recallLessons(file, "targets/none", "anything", 5), []);
}));

test("an empty or missing book recalls nothing and adds no section to the brief", inBook(async (file) => {
  assert.deepEqual(readLessons(file), []);
  assert.deepEqual(await recallLessons(file, "targets/stripe-webhooks", "price", 3), []);
  assert.equal(lessonsSection([]), "");
}));

test("the brief's section names each lesson's run and says the checks still judge the change", () => {
  const section = lessonsSection([{ lesson: { id: "abc", ...lesson({}) }, score: 5.7 }]);
  assert.match(section, /^## Lessons from earlier repairs of this system \(Omega memory\)/);
  assert.match(section, /- a delayed price\.updated brings back a deleted price \(run `runs\/night-a`\): replay sent attempt 1 back/);
  assert.match(section, /the checks still judge your change/);
});

test("machine paths are cut down to the file name, and other text is kept", () => {
  assert.equal(withoutMachinePaths("at C:\\Users\\someone\\w\\src\\a.test.ts:3:5 failed"), "at a.test.ts:3:5 failed");
  assert.equal(withoutMachinePaths("(/home/someone/w/src/b.ts:9)"), "(b.ts:9)");
  assert.equal(withoutMachinePaths("see src/handlers/refunds.ts and 1/2 passed"), "see src/handlers/refunds.ts and 1/2 passed");
});

test("a long summary keeps its first lines, joined, and is cut to length", () => {
  assert.equal(shortSummary("one\n\n two \nthree\nfour\nfive"), "one / two / three / four");
  assert.ok(shortSummary("x".repeat(2000)).endsWith("..."));
  assert.equal(shortSummary("x".repeat(2000)).length, 603);
});

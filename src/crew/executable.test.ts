import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ExecutableNotFoundError, findExecutable } from "./executable.ts";

test("findExecutable returns the first absolute match and ignores relative PATH entries", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "afterimage-exe-"));
  try {
    const first = path.join(root, "first");
    const second = path.join(root, "second");
    mkdirSync(first);
    mkdirSync(second);
    writeFileSync(path.join(second, "tool.exe"), "");
    writeFileSync(path.join(second, "tool"), "");
    const pathVariable = ["relative-dir", first, second].join(path.delimiter);
    assert.equal(findExecutable("tool", { pathVariable, platform: "win32" }), path.join(second, "tool.exe"));
    assert.equal(findExecutable("tool", { pathVariable, platform: "linux" }), path.join(second, "tool"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("findExecutable refuses a folder with the program's name and reports a missing program", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "afterimage-exe-"));
  try {
    mkdirSync(path.join(root, "tool"));
    assert.throws(() => findExecutable("tool", { pathVariable: root, platform: "linux" }), ExecutableNotFoundError);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

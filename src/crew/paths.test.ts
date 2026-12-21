import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { confine, PathOutsideRootError, recordedTarget, safeIdentifier } from "./paths.ts";

function scratch(): string {
  return mkdtempSync(path.join(os.tmpdir(), "afterimage-paths-"));
}

test("confine keeps a path that stays inside the root, existing or not", () => {
  const root = scratch();
  try {
    mkdirSync(path.join(root, "runs"));
    assert.equal(path.basename(confine(root, "runs")), "runs");
    assert.equal(path.basename(confine(root, path.join("runs", "not-yet"))), "not-yet");
    assert.equal(confine(root, "."), confine(root, ""));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("confine refuses parent steps, absolute paths elsewhere and sibling prefixes", () => {
  const root = scratch();
  try {
    assert.throws(() => confine(root, path.join("..", "x")), PathOutsideRootError);
    assert.throws(() => confine(root, path.join("runs", "..", "..", "x")), PathOutsideRootError);
    assert.throws(() => confine(root, os.homedir()), PathOutsideRootError);
    assert.throws(() => confine(root, `${root}-sibling`), PathOutsideRootError);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("confine follows a symbolic link that leads out of the root", (t) => {
  const root = scratch();
  const outside = scratch();
  try {
    try {
      symlinkSync(outside, path.join(root, "escape"), "junction");
    } catch {
      t.skip("this machine does not allow links");
      return;
    }
    assert.throws(() => confine(root, path.join("escape", "file")), PathOutsideRootError);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("safeIdentifier accepts finding ids and refuses anything that could name another folder", () => {
  assert.equal(safeIdentifier("finding-0123456789ab"), "finding-0123456789ab");
  for (const bad of ["", "..", "../x", "a/b", "a\\b", "Finding", "-x", "a".repeat(129), "x\u0000"]) {
    assert.throws(() => safeIdentifier(bad), /not a safe identifier/, bad);
  }
});

test("recordedTarget keeps a target inside the working directory relative and leaves others alone", () => {
  const cwd = path.join(os.tmpdir(), "afterimage-cwd");
  assert.equal(recordedTarget(cwd, path.join(cwd, "targets", "storefront")), path.join("targets", "storefront"));
  assert.equal(recordedTarget(cwd, path.join(os.tmpdir(), "elsewhere")), path.join(os.tmpdir(), "elsewhere"));
  assert.equal(recordedTarget(cwd, cwd), cwd);
});

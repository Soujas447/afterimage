import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api.ts";
import type { ApiContext } from "./api.ts";
import { createUiServer, listenUi } from "./server.ts";
import type { SettingsPorts } from "./settings.ts";
import { resolveInside } from "./static.ts";

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = path.join(PROJECT, "test-fixtures", "live-run-2026-12-20");
const PORTS: SettingsPorts = {
  probeTirion: () => Promise.resolve({ status: "unreachable", detail: "not probed in tests" }),
  probeSonar: () => Promise.resolve({ status: "unreachable", detail: "not probed in tests" }),
};

function context(runDir: string): ApiContext {
  return { runDir, env: {}, ports: PORTS };
}

async function body(pathname: string, runDir = FIXTURE): Promise<Record<string, unknown>> {
  const result = await handleApi(pathname, context(runDir));
  assert.equal(result.status, 200, pathname);
  assert.ok("body" in result);
  return result.body as Record<string, unknown>;
}

let server: Server;
let base: string;

before(async () => {
  server = createUiServer({ runDir: FIXTURE, uiDir: path.join(PROJECT, "ui"), fontsDir: path.join(PROJECT, "node_modules", "@fontsource-variable"), env: {}, ports: PORTS });
  base = await listenUi(server, 0);
});

after(() => {
  server.close();
});

test("the overview of a real run names its most serious open finding and the chain is intact", async () => {
  const data = await body("/api/overview");
  const run = data["run"] as { chain: { ok: boolean; records: number }; findings: number };
  assert.deepEqual([run.chain.ok, run.chain.records, run.findings], [true, 59, 8]);
  const top = data["top"] as { sentence: string; history: { deliveries: unknown[] } };
  assert.match(top.sentence, /^Confirmed: /);
  assert.doesNotMatch(top.sentence, /\.\./);
  assert.ok(top.history.deliveries.length > 0);
});

test("findings are ranked confirmed first and every investigation reads back", async () => {
  const data = await body("/api/investigations");
  const findings = data["findings"] as { id: string; verdict: string }[];
  const ranks = findings.map((f) => ["confirmed", "suspicious", "needs-review"].indexOf(f.verdict));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  for (const finding of findings) {
    const one = await body(`/api/investigations/${finding.id}`);
    assert.equal(one["id"], finding.id);
  }
});

test("an unknown finding, an inherited property name and a bad route are 404", async () => {
  for (const pathname of ["/api/investigations/finding-000000000000", "/api/investigations/constructor", "/api/nope"]) {
    assert.equal((await handleApi(pathname, context(FIXTURE))).status, 404, pathname);
  }
});

test("evidence names and ids that try to leave the run are refused", async () => {
  for (const pathname of ["/api/evidence/..%2F..%2Fsecrets/diff.patch", "/api/evidence/finding-409313c0b853/..%2Fstate.json", "/api/evidence/%2E%2E/diff.patch"]) {
    assert.equal((await handleApi(pathname, context(FIXTURE))).status, 404, pathname);
  }
  assert.equal((await handleApi("/api/evidence/%E0%A4%A/diff.patch", context(FIXTURE))).status, 400);
});

test("static files cannot be read outside the interface folder", async () => {
  const ui = path.join(PROJECT, "ui");
  for (const relative of ["../package.json", "..\\package.json", "/../package.json", "C:\\Windows\\win.ini", "a\0b"]) {
    const resolved = resolveInside(ui, relative);
    assert.ok(resolved === null || resolved.startsWith(ui + path.sep), relative);
  }
  for (const url of ["/..%2Fpackage.json", "/%2e%2e/package.json", "/fonts/../package.json"]) {
    const response = await fetch(new URL(url, base));
    assert.notEqual(response.status, 200, url);
  }
});

test("the server is read-only, loopback-only and forbids script from anywhere but itself", async () => {
  const post = await fetch(new URL("/api/run", base), { method: "POST" });
  assert.equal(post.status, 405);
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy") ?? "", /script-src 'self'/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  const port = new URL(base).port;
  const other = await new Promise<number>((resolve) => {
    import("node:http").then(({ request }) => {
      const req = request({ host: "127.0.0.1", port, path: "/api/run", headers: { host: "evil.example" } }, (res) => resolve(res.statusCode ?? 0));
      req.end();
    });
  });
  assert.equal(other, 403);
});

test("an empty run folder reads as no run, not as an error", async () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), "afterimage-empty-"));
  try {
    const data = await body("/api/overview", empty);
    const run = data["run"] as { hasState: boolean; chain: unknown };
    assert.equal(run.hasState, false);
    assert.equal(run.chain, null);
    assert.equal(data["top"], null);
    assert.deepEqual((await body("/api/repairs", empty))["repairs"], []);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("a hostile title comes back as data and is escaped in the markdown report", async () => {
  const copy = mkdtempSync(path.join(os.tmpdir(), "afterimage-hostile-"));
  try {
    cpSync(FIXTURE, copy, { recursive: true });
    const statePath = path.join(copy, "state.json");
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { findings: Record<string, { title: string }> };
    const hostile = "<img src=x onerror=alert(1)> [link](javascript:alert(1)) *bold*";
    for (const finding of Object.values(state.findings)) finding.title = hostile;
    writeFileSync(statePath, JSON.stringify(state));
    const list = (await body("/api/investigations", copy))["findings"] as { title: string }[];
    assert.equal(list[0]?.title, hostile);
    const markdown = String((await body("/api/report", copy))["markdown"]);
    assert.doesNotMatch(markdown, /<img/);
    assert.doesNotMatch(markdown, /(?<!\\)\]\(javascript:/);
    assert.match(markdown, /\\\[link\\\]/);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("a Tirion transcript is served as a sandboxed page that runs no script", async () => {
  const runDir = mkdtempSync(path.join(os.tmpdir(), "transcript-"));
  cpSync(FIXTURE, runDir, { recursive: true });
  const id = "finding-409313c0b853";
  writeFileSync(path.join(runDir, "evidence", id, "tirion-session-1.html"), "<html><style>p{}</style><p>session</p></html>");
  const own = createUiServer({ runDir, uiDir: path.join(PROJECT, "ui"), fontsDir: path.join(PROJECT, "node_modules", "@fontsource-variable"), env: {}, ports: PORTS });
  const url = await listenUi(own, 0);
  try {
    const response = await fetch(`${url}api/evidence/${id}/tirion-session-1.html`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    const policy = response.headers.get("content-security-policy") ?? "";
    assert.match(policy, /^sandbox;/);
    assert.doesNotMatch(policy, /script-src/);
    for (const name of ["tirion-session-0.html", "tirion-session-1.htm", "tirion-session-1.html.js"]) {
      assert.equal((await fetch(`${url}api/evidence/${id}/${name}`)).status, 404, name);
    }
    const detail = await body(`/api/investigations/${id}`, runDir);
    assert.deepEqual((detail["tirion"] as { transcripts: string[] }).transcripts, ["tirion-session-1.html"]);
  } finally {
    own.close();
    rmSync(runDir, { recursive: true, force: true });
  }
});

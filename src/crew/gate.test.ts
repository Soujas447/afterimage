import assert from "node:assert/strict";
import { test } from "node:test";
import { sonarCloudGate } from "./gate.ts";
import type { HttpResponse, SonarPorts } from "./gate.ts";

const env = { SONAR_TOKEN: "tok-secret", SONAR_ORGANIZATION: "org", SONAR_PROJECT_KEY: "proj", AFTERIMAGE_PUBLISH: "1" };
const input = { worktree: { path: "/w", branch: "afterimage/x", base: "b" }, investigationId: "x", title: "t" };

function reply(body: unknown, ok = true): HttpResponse {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

function ports(gateStatus: unknown, overrides: Partial<SonarPorts> = {}): SonarPorts {
  return {
    fetch: async (url) => {
      if (url.includes("/api/ce/task")) return reply({ task: { status: "SUCCESS", analysisId: "an1" } });
      if (url.includes("project_status")) return reply({ projectStatus: gateStatus });
      return reply({ issues: [{ key: "i", rule: "r", severity: "MAJOR", message: "m", component: "c", line: 3 }] });
    },
    publish: async () => 7,
    scan: async () => undefined,
    readTaskId: async () => "task1",
    sleep: async () => undefined,
    pollMs: 1,
    maxPolls: 3,
    ...overrides,
  };
}

test("missing configuration is unavailable and names only variable names", async () => {
  const result = await sonarCloudGate({ SONAR_TOKEN: "tok-secret" }, ports({})).check(input);
  assert.equal(result.status, "unavailable");
  assert.ok(result.status === "unavailable" && result.reason.includes("SONAR_ORGANIZATION") && !result.reason.includes("tok-secret"));
});

test("without AFTERIMAGE_PUBLISH=1 nothing is published", async () => {
  let published = false;
  const gate = sonarCloudGate({ ...env, AFTERIMAGE_PUBLISH: "0" }, ports({}, { publish: async () => ((published = true), 1) }));
  assert.equal((await gate.check(input)).status, "unavailable");
  assert.equal(published, false);
});

test("OK passes, ERROR fails with conditions and issues", async () => {
  const ok = await sonarCloudGate(env, ports({ status: "OK", conditions: [] })).check(input);
  assert.equal(ok.status, "passed");
  const conditions = [{ status: "ERROR", metricKey: "new_bugs", actualValue: "1", errorThreshold: "0" }];
  const bad = await sonarCloudGate(env, ports({ status: "ERROR", conditions })).check(input);
  assert.ok(bad.status === "failed" && bad.conditions[0]?.metric === "new_bugs" && bad.issues.length === 1);
});

test("NONE, an HTTP error and a task that never ends are unavailable, and the token never leaks", async () => {
  assert.equal((await sonarCloudGate(env, ports({ status: "NONE" })).check(input)).status, "unavailable");
  const broken = ports({}, { fetch: async () => reply({}, false) });
  assert.equal((await sonarCloudGate(env, broken).check(input)).status, "unavailable");
  const pending = ports({}, { fetch: async () => reply({ task: { status: "PENDING" } }) });
  const result = await sonarCloudGate(env, pending).check(input);
  assert.ok(result.status === "unavailable" && !result.reason.includes("tok-secret"));
  const throwing = ports({}, { scan: async () => { throw new Error("boom tok-secret"); } });
  const leaked = await sonarCloudGate(env, throwing).check(input);
  assert.ok(leaked.status === "unavailable" && !leaked.reason.includes("tok-secret"));
});

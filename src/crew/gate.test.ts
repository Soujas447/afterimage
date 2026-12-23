import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { describeMeasures, sonarCloudGate, sonarConfigFromEnv, withoutTrailingSlashes } from "./gate.ts";
import type { GateResult, SonarPorts } from "./gate.ts";

const COMMIT = "c0ffee";
const PULL_REQUEST = { number: 7, url: "https://github.com/o/r/pull/7" };
const input = { worktree: { path: "/w", branch: "afterimage/x", base: "b" }, investigationId: "x", title: "t" };
const ISSUE = { key: "i1", rule: "typescript:S2871", severity: "MAJOR", message: "m", component: "proj:src/a.ts", line: 3 };

interface FakeSonar {
  /** Commit the pull request was analysed at, or null when no analysis exists. */
  analysed: string | null;
  gate: unknown;
  issues: unknown[];
  /** Files with measures, as /api/measures/component_tree returns them. */
  measures?: unknown[];
  /** Security hotspots, as /api/hotspots/search returns them. */
  hotspots?: unknown[];
  /** The pull request's own measures, as /api/measures/component returns them. */
  newCode?: unknown[];
  /** The path whose answer is an HTTP error. */
  failing?: string;
}

interface Running {
  readonly url: string;
  readonly requests: string[];
  readonly headers: IncomingMessage["headers"][];
  close(): Promise<void>;
}

function answer(state: FakeSonar, path: string): unknown {
  if (path === "/api/project_pull_requests/list") {
    const entries = state.analysed === null ? [] : [{ key: "7", analysisDate: "2026-01-02T03:04:05+0000", commit: { sha: state.analysed } }];
    return { pullRequests: [{ key: "6", commit: { sha: COMMIT } }, ...entries] };
  }
  if (path === "/api/qualitygates/project_status") return { projectStatus: state.gate };
  if (path === "/api/measures/component_tree") return { components: state.measures ?? [] };
  if (path === "/api/measures/component") return { component: { key: "proj", measures: state.newCode ?? [] } };
  if (path === "/api/hotspots/search") return { hotspots: state.hotspots ?? [] };
  if (path === "/api/project_analyses/search") return { analyses: [{ revision: COMMIT, date: "2026-12-21T05:00:00+0000" }] };
  return { issues: state.issues };
}

async function startSonar(state: FakeSonar): Promise<Running> {
  const requests: string[] = [];
  const headers: IncomingMessage["headers"][] = [];
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    requests.push(`${url.pathname}?${url.searchParams.toString()}`);
    headers.push(request.headers);
    const failing = state.failing === url.pathname;
    response.writeHead(failing ? 500 : 200, { "content-type": "application/json" });
    response.end(JSON.stringify(failing ? { errors: [{ msg: "boom" }] } : answer(state, url.pathname)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const close = (): Promise<void> => new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${port}`, requests, headers, close };
}

function ports(overrides: Partial<SonarPorts> = {}): SonarPorts {
  return {
    fetch: (url) => fetch(url),
    publish: async () => PULL_REQUEST,
    headCommit: async () => COMMIT,
    sleep: async () => undefined,
    pollMs: 1,
    maxPolls: 3,
    ...overrides,
  };
}

async function check(state: FakeSonar, overrides: Partial<SonarPorts> = {}): Promise<{ result: GateResult; sonar: Running }> {
  const sonar = await startSonar(state);
  try {
    const env = { AFTERIMAGE_PUBLISH: "1", SONAR_HOST_URL: sonar.url, SONAR_PROJECT_KEY: "proj" };
    return { result: await sonarCloudGate(env, ports(overrides)).check(input), sonar };
  } finally {
    await sonar.close();
  }
}

test("OK for the exact commit passes and keeps the evidence", async () => {
  const { result, sonar } = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [] });
  assert.ok(result.status === "passed");
  assert.equal(result.evidence.commit, COMMIT);
  assert.equal(result.evidence.pullRequestUrl, PULL_REQUEST.url);
  assert.equal(result.evidence.analysisDate, "2026-01-02T03:04:05+0000");
  assert.equal(result.evidence.dashboardUrl, `${sonar.url}/dashboard?id=proj&pullRequest=7`);
  assert.ok(sonar.requests.includes("/api/project_pull_requests/list?project=proj"));
  assert.ok(sonar.requests.includes("/api/qualitygates/project_status?projectKey=proj&pullRequest=7"));
  assert.ok(sonar.requests.includes("/api/issues/search?componentKeys=proj&pullRequest=7&resolved=false&ps=500"));
});

test("no credentials are sent", async () => {
  const { sonar } = await check({ analysed: COMMIT, gate: { status: "OK" }, issues: [] });
  assert.ok(sonar.headers.length > 0 && sonar.headers.every((headers) => headers["authorization"] === undefined));
});

test("an open issue is returned even when the gate passes", async () => {
  const { result } = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [ISSUE] });
  assert.ok(result.status === "passed" && result.issues.length === 1 && result.issues[0]?.rule === "typescript:S2871");
});

test("an analysis of a different commit is not accepted and the gate is never read", async () => {
  const { result, sonar } = await check({ analysed: "old", gate: { status: "OK" }, issues: [] });
  assert.ok(result.status === "unavailable");
  assert.ok(result.reason.includes(COMMIT) && result.reason.includes("old"));
  assert.ok(!sonar.requests.some((request) => request.startsWith("/api/qualitygates")));
});

test("a stale analysis is replaced by the right one while polling", async () => {
  const state: FakeSonar = { analysed: "old", gate: { status: "OK" }, issues: [] };
  let sleeps = 0;
  const { result } = await check(state, { sleep: async () => { sleeps++; state.analysed = COMMIT; } });
  assert.equal(result.status, "passed");
  assert.equal(sleeps, 1);
});

test("a pull request that is never analysed times out as unavailable", async () => {
  let sleeps = 0;
  const { result } = await check({ analysed: null, gate: { status: "OK" }, issues: [] }, { sleep: async () => { sleeps++; } });
  assert.ok(result.status === "unavailable" && result.reason.includes("in time"));
  assert.equal(sleeps, 3);
});

test("NONE and an unknown status are unavailable", async () => {
  for (const status of ["NONE", "WARN", ""]) {
    const { result } = await check({ analysed: COMMIT, gate: { status }, issues: [] });
    assert.ok(result.status === "unavailable" && result.reason.includes("not OK or ERROR"), status);
  }
});

test("ERROR fails with the conditions and the issues", async () => {
  const conditions = [{ status: "ERROR", metricKey: "new_bugs", actualValue: "1", errorThreshold: "0" }];
  const { result } = await check({ analysed: COMMIT, gate: { status: "ERROR", conditions }, issues: [ISSUE] });
  assert.ok(result.status === "failed");
  assert.deepEqual(result.conditions, [{ metric: "new_bugs", status: "ERROR", actual: "1", threshold: "0" }]);
  assert.equal(result.issues[0]?.line, 3);
  assert.equal(result.evidence.commit, COMMIT);
});

test("an HTTP 500 from any endpoint is unavailable", async () => {
  for (const failing of ["/api/project_pull_requests/list", "/api/qualitygates/project_status", "/api/issues/search"]) {
    const { result } = await check({ analysed: COMMIT, gate: { status: "OK" }, issues: [], failing });
    assert.ok(result.status === "unavailable" && result.reason.includes("HTTP 500"), failing);
  }
});

test("a server that cannot be reached is unavailable", async () => {
  const closed = await startSonar({ analysed: COMMIT, gate: { status: "OK" }, issues: [] });
  await closed.close();
  const env = { AFTERIMAGE_PUBLISH: "1", SONAR_HOST_URL: closed.url };
  assert.equal((await sonarCloudGate(env, ports()).check(input)).status, "unavailable");
});

test("a failure to publish is unavailable", async () => {
  const failing = ports({ publish: async () => { throw new Error("gh pr create failed"); } });
  const result = await sonarCloudGate({ AFTERIMAGE_PUBLISH: "1" }, failing).check(input);
  assert.ok(result.status === "unavailable" && result.reason.includes("gh pr create failed"));
});

test("without AFTERIMAGE_PUBLISH=1 nothing is published", async () => {
  let published = false;
  const gate = sonarCloudGate({}, ports({ publish: async () => ((published = true), PULL_REQUEST) }));
  assert.equal((await gate.check(input)).status, "unavailable");
  assert.equal(published, false);
});

test("trailing slashes are dropped from the server URL and nothing else changes", () => {
  assert.equal(withoutTrailingSlashes("https://sonarcloud.io///"), "https://sonarcloud.io");
  assert.equal(withoutTrailingSlashes("https://sonarcloud.io"), "https://sonarcloud.io");
  assert.equal(withoutTrailingSlashes("///"), "");
  assert.equal(sonarConfigFromEnv({ SONAR_HOST_URL: "https://example.test/sonar/" }).serverUrl, "https://example.test/sonar");
  assert.equal(sonarConfigFromEnv({}).publish, false);
});

/** The shape SonarQube Cloud returned for pull request 3 on 21 Dec 2026. */
const DUPLICATION_MEASURES = [
  { path: "targets/storefront/src/handlers/refunds-idempotency.test.ts", measures: [{ metric: "new_duplicated_lines", periods: [{ index: 1, value: "15", bestValue: false }] }] },
  { path: "targets/storefront/src/handlers/refunds.ts", measures: [{ metric: "new_duplicated_lines", periods: [{ index: 1, value: "0", bestValue: true }] }] },
  { path: "targets/storefront/src/handlers/refunds.test.ts", measures: [{ metric: "new_duplicated_lines", periods: [{ index: 1, value: "15", bestValue: false }] }] },
];
const DUPLICATION_GATE = { status: "ERROR", conditions: [{ status: "ERROR", metricKey: "new_duplicated_lines_density", actualValue: "37.0", errorThreshold: "3" }] };

test("a failed duplication condition names the files whose new lines are duplicated", async () => {
  const { result, sonar } = await check({ analysed: COMMIT, gate: DUPLICATION_GATE, issues: [], measures: DUPLICATION_MEASURES });
  assert.ok(result.status === "failed");
  assert.deepEqual(
    result.issues.map((issue) => [issue.component, issue.message]),
    [
      ["targets/storefront/src/handlers/refunds-idempotency.test.ts", "15 new lines here repeat code elsewhere in the change"],
      ["targets/storefront/src/handlers/refunds.test.ts", "15 new lines here repeat code elsewhere in the change"],
    ],
  );
  assert.ok(sonar.requests.some((r) => r.startsWith("/api/measures/component_tree?component=proj&pullRequest=7")));
});

test("duplicated files are not looked up when duplication did not fail, and a failed lookup changes nothing", async () => {
  const other = await check({ analysed: COMMIT, gate: { status: "ERROR", conditions: [] }, issues: [ISSUE], measures: DUPLICATION_MEASURES });
  assert.ok(!other.sonar.requests.some((r) => r.startsWith("/api/measures/")));
  const broken = await check({ analysed: COMMIT, gate: DUPLICATION_GATE, issues: [ISSUE], failing: "/api/measures/component_tree" });
  assert.ok(broken.result.status === "failed");
  assert.deepEqual(broken.result.issues.map((issue) => issue.key), ["i1"]);
});

test("the base branch's own gate is read without publishing anything", async () => {
  const sonar = await startSonar({ analysed: null, gate: { status: "ERROR", conditions: [{ metricKey: "new_reliability_rating", status: "ERROR", actualValue: "3", errorThreshold: "1" }] }, issues: [] });
  let published = 0;
  try {
    const gate = sonarCloudGate({ SONAR_HOST_URL: sonar.url, SONAR_PROJECT_KEY: "proj" }, ports({ publish: async () => { published += 1; return PULL_REQUEST; } }));
    const main = await gate.baseStatus?.();
    assert.deepEqual(main, { status: "ERROR", branch: "main", revision: COMMIT, analysisDate: "2026-12-21T05:00:00+0000", failing: ["new_reliability_rating"] });
    assert.ok(sonar.requests.includes("/api/qualitygates/project_status?projectKey=proj&branch=main"));
    assert.equal(published, 0);
  } finally {
    await sonar.close();
  }
});

test("an unreadable base branch gate is unavailable, with the reason", async () => {
  const sonar = await startSonar({ analysed: null, gate: { status: "OK" }, issues: [], failing: "/api/qualitygates/project_status" });
  try {
    const main = await sonarCloudGate({ SONAR_HOST_URL: sonar.url, SONAR_PROJECT_KEY: "proj" }, ports()).baseStatus?.();
    assert.equal(main?.status, "unavailable");
  } finally {
    await sonar.close();
  }
});

/** The shape SonarQube Cloud returned for pull request 97 on 23 Dec 2026, trimmed to five measures. */
const PR_97_MEASURES = [
  { metric: "new_security_hotspots", periods: [{ index: 1, value: "0", bestValue: true }] },
  { metric: "new_lines", periods: [{ index: 1, value: "217" }] },
  { metric: "new_bugs", periods: [{ index: 1, value: "0", bestValue: true }] },
  { metric: "new_reliability_rating", periods: [{ index: 1, value: "1.0", bestValue: true }] },
  { metric: "new_duplicated_lines_density", periods: [{ index: 1, value: "0.4608294930875576", bestValue: false }] },
];

test("a passing gate records the new code's measures, in a fixed order", async () => {
  const { result, sonar } = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [], newCode: PR_97_MEASURES });
  assert.ok(result.status === "passed");
  assert.deepEqual(result.measures?.map((m) => m.metric), ["new_lines", "new_bugs", "new_security_hotspots", "new_duplicated_lines_density", "new_reliability_rating"]);
  assert.equal(describeMeasures(result.measures ?? []), "217 lines, 0 bugs, 0 security hotspots, 0.5% duplicated, rated A for reliability");
  assert.ok(sonar.requests.some((r) => r.startsWith("/api/measures/component?component=proj&pullRequest=7&metricKeys=new_lines%2Cnew_bugs")));
});

test("measures that cannot be read leave the passing answer as it was", async () => {
  const { result } = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [], failing: "/api/measures/component" });
  assert.ok(result.status === "passed");
  assert.deepEqual(result.measures, []);
});

test("a security hotspot still to review is returned with the issues, and an unreadable list is unavailable", async () => {
  const hotspot = { key: "h1", component: "proj:src/a.ts", line: 9, message: "Make sure this regex is safe", ruleKey: "typescript:S5852", vulnerabilityProbability: "MEDIUM" };
  const { result, sonar } = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [ISSUE], hotspots: [hotspot] });
  assert.ok(result.status === "passed");
  assert.deepEqual(result.issues.map((issue) => [issue.key, issue.severity, issue.line]), [["i1", "MAJOR", 3], ["hotspot:h1", "HOTSPOT MEDIUM", 9]]);
  assert.equal(result.issues[1]?.message, "security hotspot to review: Make sure this regex is safe");
  assert.ok(sonar.requests.includes("/api/hotspots/search?projectKey=proj&pullRequest=7&status=TO_REVIEW&ps=500"));
  const broken = await check({ analysed: COMMIT, gate: { status: "OK", conditions: [] }, issues: [], failing: "/api/hotspots/search" });
  assert.equal(broken.result.status, "unavailable");
});

test("measures in words name only what SonarQube gave", () => {
  assert.equal(describeMeasures([]), "");
  assert.equal(describeMeasures([{ metric: "new_security_rating", value: "2" }, { metric: "new_maintainability_rating", value: "1" }]), "rated B for security, A for maintainability");
});

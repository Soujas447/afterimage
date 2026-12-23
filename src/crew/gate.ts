import { execFile } from "node:child_process";
import { executable } from "./executable.ts";
import { asList, asNumber, asRecord, asText } from "./json.ts";
import type { Worktree } from "./worktree.ts";
import { git, headRevision } from "./worktree.ts";

export interface GateCondition {
  readonly metric: string;
  readonly status: string;
  readonly actual: string | null;
  readonly threshold: string | null;
}

export interface GateIssue {
  readonly key: string;
  readonly rule: string;
  readonly severity: string;
  readonly message: string;
  readonly component: string;
  readonly line: number | null;
}

/** One measure of the pull request's new code, as SonarQube Cloud reported it. */
export interface GateMeasure {
  readonly metric: string;
  readonly value: string;
}

/** The new-code measures recorded for a passing gate, so a clean bill names what was measured. */
export const NEW_CODE_METRICS = [
  "new_lines",
  "new_bugs",
  "new_vulnerabilities",
  "new_code_smells",
  "new_security_hotspots",
  "new_duplicated_lines_density",
  "new_reliability_rating",
  "new_security_rating",
  "new_maintainability_rating",
] as const;

const COUNTED: ReadonlyArray<readonly [string, string]> = [
  ["new_lines", "lines"],
  ["new_bugs", "bugs"],
  ["new_vulnerabilities", "vulnerabilities"],
  ["new_code_smells", "code smells"],
  ["new_security_hotspots", "security hotspots"],
];
const RATED: ReadonlyArray<readonly [string, string]> = [
  ["new_reliability_rating", "reliability"],
  ["new_security_rating", "security"],
  ["new_maintainability_rating", "maintainability"],
];

function ratingLetter(value: string): string {
  return "ABCDE"[Math.round(Number(value)) - 1] ?? value;
}

/** The measures in words, for example "217 lines, 0 bugs, … 0.5% duplicated, rated A for reliability, …". */
export function describeMeasures(measures: readonly GateMeasure[]): string {
  const value = (metric: string): string | undefined => measures.find((measure) => measure.metric === metric)?.value;
  const counted = COUNTED.flatMap(([metric, noun]) => (value(metric) === undefined ? [] : [`${value(metric)} ${noun}`]));
  const density = value("new_duplicated_lines_density");
  const duplicated = density === undefined ? [] : [`${Number(density).toFixed(1)}% duplicated`];
  const rated = RATED.flatMap(([metric, noun]) => (value(metric) === undefined ? [] : [`${ratingLetter(value(metric) ?? "")} for ${noun}`]));
  const ratings = rated.length === 0 ? [] : [`rated ${rated.join(", ")}`];
  return [...counted, ...duplicated, ...ratings].join(", ");
}

/** What a person needs to check the gate's answer: where it was given, for which commit and when. */
export interface GateEvidence {
  readonly pullRequestUrl: string;
  readonly commit: string;
  readonly analysisDate: string;
  readonly dashboardUrl: string;
}

/**
 * `passed` needs status `OK` for the exact commit that was pushed. Anything else that is not an
 * `ERROR` answer is `unavailable`. Open issues and security hotspots still to review are returned in
 * both answers. A passing answer also carries the new code's measures, when SonarQube gave them.
 */
export type GateResult =
  | {
      readonly status: "passed";
      readonly conditions: readonly GateCondition[];
      readonly issues: readonly GateIssue[];
      readonly evidence: GateEvidence;
      readonly measures?: readonly GateMeasure[];
    }
  | { readonly status: "failed"; readonly conditions: readonly GateCondition[]; readonly issues: readonly GateIssue[]; readonly evidence: GateEvidence }
  | { readonly status: "unavailable"; readonly reason: string };

export interface GateInput {
  readonly worktree: Worktree;
  readonly investigationId: string;
  readonly title: string;
}

/** The quality gate of the base branch itself, as SonarQube Cloud last analysed it. */
export type BranchGate =
  | {
      readonly status: "OK" | "ERROR";
      readonly branch: string;
      readonly revision: string;
      readonly analysisDate: string;
      readonly failing: readonly string[];
    }
  | { readonly status: "unavailable"; readonly branch: string; readonly reason: string };

export interface QualityGate {
  check(input: GateInput): Promise<GateResult>;
  /** Reads the base branch's own gate. Read-only: nothing is pushed. */
  baseStatus?(): Promise<BranchGate>;
}

/** The gate used when nothing is configured. */
export function unavailableGate(reason: string): QualityGate {
  return { check: async () => ({ status: "unavailable", reason }) };
}

export interface SonarConfig {
  readonly serverUrl: string;
  readonly projectKey: string;
  readonly publish: boolean;
  readonly baseBranch: string;
  readonly remote: string;
}

/** The public SonarQube Cloud project. Reading a public project's results needs no credentials. */
export const DEFAULT_SONAR_URL = "https://sonarcloud.io";
export const DEFAULT_PROJECT_KEY = "Soujas447_afterimage";

/** Drops trailing slashes without a regular expression. */
export function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") end -= 1;
  return url.slice(0, end);
}

export function sonarConfigFromEnv(env: Readonly<Record<string, string | undefined>>): SonarConfig {
  return {
    serverUrl: withoutTrailingSlashes(env["SONAR_HOST_URL"] ?? DEFAULT_SONAR_URL),
    projectKey: env["SONAR_PROJECT_KEY"] ?? DEFAULT_PROJECT_KEY,
    publish: env["AFTERIMAGE_PUBLISH"] === "1",
    baseBranch: env["AFTERIMAGE_BASE_BRANCH"] ?? "main",
    remote: env["AFTERIMAGE_REMOTE"] ?? "origin",
  };
}

export interface HttpResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface PullRequest {
  readonly number: number;
  readonly url: string;
}

/** Thirty minutes of polling, in `POLL_MS` steps. Analysis can lag well behind the push when SonarQube is busy. */
export const POLL_MS = 15_000;
export const MAX_POLLS = 120;

/** The side effects of the gate, injected so the protocol can be tested without GitHub. */
export interface SonarPorts {
  fetch(url: string): Promise<HttpResponse>;
  /** Pushes the branch and opens (or finds) its pull request into the base branch. Never merges. */
  publish(worktree: Worktree, title: string, config: SonarConfig): Promise<PullRequest>;
  /** The commit the branch points at, which is the commit that was pushed. */
  headCommit(worktree: Worktree): Promise<string>;
  sleep(ms: number): Promise<void>;
  readonly pollMs: number;
  readonly maxPolls: number;
}

class Unavailable extends Error {}

function run(command: string, args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(executable(command), [...args], { cwd, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error(`${command} ${args[0] ?? ""} failed: ${stderr.trim() || error.message}`));
    });
  });
}

async function existingPullRequest(worktree: Worktree): Promise<PullRequest | null> {
  try {
    const out = await run("gh", ["pr", "view", worktree.branch, "--json", "number,url,state"], worktree.path);
    const found = asRecord(JSON.parse(out));
    const number = asNumber(found["number"]);
    if (number === null || asText(found["state"]) !== "OPEN") return null;
    return { number, url: asText(found["url"]) };
  } catch {
    return null;
  }
}

async function publishWithGit(worktree: Worktree, title: string, config: SonarConfig): Promise<PullRequest> {
  await git(worktree.path, ["push", "--force-with-lease", config.remote, worktree.branch]);
  const existing = await existingPullRequest(worktree);
  if (existing !== null) return existing;
  const body = "Opened by AFTERIMAGE. A person decides whether to merge.";
  await run("gh", ["pr", "create", "--head", worktree.branch, "--base", config.baseBranch, "--title", title, "--body", body], worktree.path);
  const created = await existingPullRequest(worktree);
  if (created === null) throw new Unavailable("the pull request was created but could not be read back");
  return created;
}

export function defaultSonarPorts(): SonarPorts {
  return {
    fetch: (url) => fetch(url),
    publish: publishWithGit,
    headCommit: (worktree) => headRevision(worktree.path),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    pollMs: POLL_MS,
    maxPolls: MAX_POLLS,
  };
}

function toCondition(entry: unknown): GateCondition {
  const item = asRecord(entry);
  return {
    metric: asText(item["metricKey"]),
    status: asText(item["status"]),
    actual: asText(item["actualValue"]) || null,
    threshold: asText(item["errorThreshold"]) || null,
  };
}

function toIssue(entry: unknown): GateIssue {
  const item = asRecord(entry);
  return {
    key: asText(item["key"]),
    rule: asText(item["rule"]),
    severity: asText(item["severity"]),
    message: asText(item["message"]),
    component: asText(item["component"]),
    line: asNumber(item["line"]),
  };
}

/** A security hotspot still to review, as an issue the repairer can act on. */
function toHotspot(entry: unknown): GateIssue {
  const item = asRecord(entry);
  return {
    key: `hotspot:${asText(item["key"])}`,
    rule: asText(item["ruleKey"]) || "security-hotspot",
    severity: `HOTSPOT ${asText(item["vulnerabilityProbability"]) || "UNKNOWN"}`,
    message: `security hotspot to review: ${asText(item["message"])}`,
    component: asText(item["component"]),
    line: asNumber(item["line"]),
  };
}

const DUPLICATED = "new_duplicated_lines";

function newValue(measure: Record<string, unknown>): number {
  const period = asRecord(asList(measure["periods"])[0] ?? measure["period"]);
  return Number(asText(period["value"]) || asText(measure["value"]) || "0");
}

function toMeasure(entry: unknown): GateMeasure {
  const measure = asRecord(entry);
  return { metric: asText(measure["metric"]), value: String(newValue(measure)) };
}

function toDuplication(entry: unknown): GateIssue[] {
  const file = asRecord(entry);
  const measure = asList(file["measures"]).map(asRecord).find((item) => asText(item["metric"]) === DUPLICATED);
  const lines = measure === undefined ? 0 : newValue(measure);
  if (!(lines > 0)) return [];
  return [{
    key: `duplication:${asText(file["path"])}`,
    rule: "new-duplicated-lines",
    severity: "MAJOR",
    message: `${lines} new lines here repeat code elsewhere in the change`,
    component: asText(file["path"]),
    line: null,
  }];
}

/** Reads the public SonarQube Cloud web API. No credentials are sent. */
class SonarClient {
  readonly #ports: SonarPorts;
  readonly #config: SonarConfig;

  constructor(ports: SonarPorts, config: SonarConfig) {
    this.#ports = ports;
    this.#config = config;
  }

  async #get(endpoint: string, query: Readonly<Record<string, string>>): Promise<Record<string, unknown>> {
    const url = `${this.#config.serverUrl}${endpoint}?${new URLSearchParams(query).toString()}`;
    const response = await this.#ports.fetch(url);
    if (!response.ok) throw new Unavailable(`SonarQube Cloud ${endpoint} answered HTTP ${response.status}`);
    return asRecord(await response.json());
  }

  /** The analysis date of the pull request, once SonarQube Cloud has analysed exactly `commit`. */
  async analysisOf(pullRequest: PullRequest, commit: string): Promise<string> {
    let seen = "none yet";
    for (let poll = 0; poll < this.#ports.maxPolls; poll++) {
      const body = await this.#get("/api/project_pull_requests/list", { project: this.#config.projectKey });
      const entry = asList(body["pullRequests"]).map(asRecord).find((item) => asText(item["key"]) === String(pullRequest.number));
      const analysed = asText(asRecord(entry?.["commit"])["sha"]);
      if (analysed === commit) return asText(entry?.["analysisDate"]);
      if (analysed !== "") seen = analysed;
      await this.#ports.sleep(this.#ports.pollMs);
    }
    throw new Unavailable(`no analysis of commit ${commit} appeared for ${pullRequest.url} in time (last analysed commit: ${seen})`);
  }

  async status(pullRequest: PullRequest): Promise<{ status: string; conditions: GateCondition[] }> {
    const query = { projectKey: this.#config.projectKey, pullRequest: String(pullRequest.number) };
    const project = asRecord((await this.#get("/api/qualitygates/project_status", query))["projectStatus"]);
    return { status: asText(project["status"]), conditions: asList(project["conditions"]).map(toCondition) };
  }

  /**
   * Files whose new code is duplicated, as issues the repairer can act on. The gate only gives a
   * percentage; this names the files. Advisory: if the lookup fails, the gate's answer stands alone.
   */
  async duplicatedFiles(pullRequest: PullRequest): Promise<GateIssue[]> {
    const query = { component: this.#config.projectKey, pullRequest: String(pullRequest.number), metricKeys: DUPLICATED, qualifiers: "FIL", ps: "500" };
    try {
      return asList((await this.#get("/api/measures/component_tree", query))["components"]).flatMap(toDuplication);
    } catch {
      return [];
    }
  }

  async branch(name: string): Promise<BranchGate> {
    const project = asRecord((await this.#get("/api/qualitygates/project_status", { projectKey: this.#config.projectKey, branch: name }))["projectStatus"]);
    const status = asText(project["status"]);
    if (status !== "OK" && status !== "ERROR") throw new Unavailable(`the gate of ${name} was "${status}", not OK or ERROR`);
    const analyses = asList((await this.#get("/api/project_analyses/search", { project: this.#config.projectKey, branch: name, ps: "1" }))["analyses"]);
    const latest = asRecord(analyses[0]);
    const failing = asList(project["conditions"]).map(toCondition).filter((c) => c.status === "ERROR").map((c) => c.metric);
    return { status, branch: name, revision: asText(latest["revision"]), analysisDate: asText(latest["date"]), failing };
  }

  async issues(pullRequest: PullRequest): Promise<GateIssue[]> {
    const query = { componentKeys: this.#config.projectKey, pullRequest: String(pullRequest.number), resolved: "false", ps: "500" };
    return asList((await this.#get("/api/issues/search", query))["issues"]).map(toIssue);
  }

  /** Security hotspots the pull request added that nobody has reviewed yet. */
  async hotspots(pullRequest: PullRequest): Promise<GateIssue[]> {
    const query = { projectKey: this.#config.projectKey, pullRequest: String(pullRequest.number), status: "TO_REVIEW", ps: "500" };
    return asList((await this.#get("/api/hotspots/search", query))["hotspots"]).map(toHotspot);
  }

  /** The new code's measures. Advisory: if the lookup fails, the gate's answer stands without them. */
  async newCodeMeasures(pullRequest: PullRequest): Promise<GateMeasure[]> {
    const query = { component: this.#config.projectKey, pullRequest: String(pullRequest.number), metricKeys: NEW_CODE_METRICS.join(",") };
    try {
      const measures = asList(asRecord((await this.#get("/api/measures/component", query))["component"])["measures"]).map(toMeasure);
      return NEW_CODE_METRICS.flatMap((metric) => measures.filter((measure) => measure.metric === metric));
    } catch {
      return [];
    }
  }
}

function dashboardUrl(config: SonarConfig, pullRequest: PullRequest): string {
  const query = new URLSearchParams({ id: config.projectKey, pullRequest: String(pullRequest.number) });
  return `${config.serverUrl}/dashboard?${query.toString()}`;
}

async function analyse(config: SonarConfig, ports: SonarPorts, input: GateInput): Promise<GateResult> {
  const pullRequest = await ports.publish(input.worktree, input.title, config);
  const commit = await ports.headCommit(input.worktree);
  const client = new SonarClient(ports, config);
  const analysisDate = await client.analysisOf(pullRequest, commit);
  const verdict = await client.status(pullRequest);
  const duplicationFailed = verdict.conditions.some((c) => c.metric === "new_duplicated_lines_density" && c.status === "ERROR");
  const issues = [
    ...(await client.issues(pullRequest)),
    ...(await client.hotspots(pullRequest)),
    ...(duplicationFailed ? await client.duplicatedFiles(pullRequest) : []),
  ];
  const evidence: GateEvidence = { pullRequestUrl: pullRequest.url, commit, analysisDate, dashboardUrl: dashboardUrl(config, pullRequest) };
  if (verdict.status === "OK") return { status: "passed", conditions: verdict.conditions, issues, evidence, measures: await client.newCodeMeasures(pullRequest) };
  if (verdict.status === "ERROR") return { status: "failed", conditions: verdict.conditions, issues, evidence };
  throw new Unavailable(`the quality gate status for ${pullRequest.url} was "${verdict.status}", not OK or ERROR`);
}

/**
 * SonarQube Cloud quality gate on a pull request, read from its public API. It publishes only when
 * `AFTERIMAGE_PUBLISH=1`, never merges, and returns `passed` only when the API says OK for the
 * exact commit that was pushed. Any missing piece is `unavailable`, with the reason.
 */
export function sonarCloudGate(
  env: Readonly<Record<string, string | undefined>> = process.env,
  ports: SonarPorts = defaultSonarPorts(),
): QualityGate {
  const config = sonarConfigFromEnv(env);
  return {
    async check(input: GateInput): Promise<GateResult> {
      if (!config.publish) {
        return { status: "unavailable", reason: "AFTERIMAGE_PUBLISH is not 1: nothing was pushed or analysed" };
      }
      try {
        return await analyse(config, ports, input);
      } catch (error) {
        return { status: "unavailable", reason: error instanceof Error ? error.message : String(error) };
      }
    },
    async baseStatus(): Promise<BranchGate> {
      try {
        return await new SonarClient(ports, config).branch(config.baseBranch);
      } catch (error) {
        return { status: "unavailable", branch: config.baseBranch, reason: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}

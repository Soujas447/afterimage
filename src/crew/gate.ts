import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { asList, asNumber, asRecord, asText } from "./json.ts";
import type { Worktree } from "./worktree.ts";
import { git } from "./worktree.ts";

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

/** `passed` needs an OK status from the quality gate API. Anything missing is `unavailable`. */
export type GateResult =
  | { readonly status: "passed"; readonly conditions: readonly GateCondition[]; readonly issues: readonly GateIssue[] }
  | { readonly status: "failed"; readonly conditions: readonly GateCondition[]; readonly issues: readonly GateIssue[] }
  | { readonly status: "unavailable"; readonly reason: string };

export interface GateInput {
  readonly worktree: Worktree;
  readonly investigationId: string;
  readonly title: string;
}

export interface QualityGate {
  check(input: GateInput): Promise<GateResult>;
}

/** The gate used when nothing is configured. */
export function unavailableGate(reason: string): QualityGate {
  return { check: async () => ({ status: "unavailable", reason }) };
}

export interface SonarConfig {
  readonly token: string;
  readonly organization: string;
  readonly projectKey: string;
  readonly serverUrl: string;
  readonly publish: boolean;
  readonly baseBranch: string;
  readonly remote: string;
}

const REQUIRED = ["SONAR_TOKEN", "SONAR_ORGANIZATION", "SONAR_PROJECT_KEY"] as const;

/** The configuration, or the names (never values) of the variables that are missing. */
export function sonarConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): { readonly config: SonarConfig } | { readonly missing: readonly string[] } {
  const missing = REQUIRED.filter((name) => (env[name] ?? "") === "");
  if (missing.length > 0) return { missing };
  return {
    config: {
      token: env["SONAR_TOKEN"] ?? "",
      organization: env["SONAR_ORGANIZATION"] ?? "",
      projectKey: env["SONAR_PROJECT_KEY"] ?? "",
      serverUrl: env["SONAR_HOST_URL"] ?? "https://sonarcloud.io",
      publish: env["AFTERIMAGE_PUBLISH"] === "1",
      baseBranch: env["AFTERIMAGE_BASE_BRANCH"] ?? "main",
      remote: env["AFTERIMAGE_REMOTE"] ?? "origin",
    },
  };
}

export interface HttpResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/** The side effects of the gate, injected so the protocol can be tested without a network. */
export interface SonarPorts {
  fetch(url: string, init: { readonly headers: Record<string, string> }): Promise<HttpResponse>;
  /** Pushes the branch and opens (or finds) its pull request. Returns the pull request number. */
  publish(worktree: Worktree, title: string, config: SonarConfig): Promise<number>;
  /** Runs the scanner in the worktree with these `sonar.*` properties. The token never goes in an argument. */
  scan(worktree: Worktree, properties: Readonly<Record<string, string>>, config: SonarConfig): Promise<void>;
  /** Reads `ceTaskId` from `.scannerwork/report-task.txt`. */
  readTaskId(worktree: Worktree): Promise<string | null>;
  sleep(ms: number): Promise<void>;
  readonly pollMs: number;
  readonly maxPolls: number;
}

class Unavailable extends Error {}

function run(command: string, args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, [...args], { cwd, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error(`${command} ${args[0] ?? ""} failed: ${stderr.trim() || error.message}`));
    });
  });
}

async function existingPullRequest(worktree: Worktree): Promise<number | null> {
  try {
    const out = await run("gh", ["pr", "view", worktree.branch, "--json", "number"], worktree.path);
    return asNumber(asRecord(JSON.parse(out))["number"]);
  } catch {
    return null;
  }
}

async function publishWithGit(worktree: Worktree, title: string, config: SonarConfig): Promise<number> {
  await git(worktree.path, ["push", "--force-with-lease", config.remote, worktree.branch]);
  const existing = await existingPullRequest(worktree);
  if (existing !== null) return existing;
  const body = "Opened by AFTERIMAGE. A person decides whether to merge.";
  await run("gh", ["pr", "create", "--head", worktree.branch, "--base", config.baseBranch, "--title", title, "--body", body], worktree.path);
  const created = await existingPullRequest(worktree);
  if (created === null) throw new Unavailable("the pull request was created but its number could not be read");
  return created;
}

type ScanFunction = (params: unknown) => unknown;

async function loadScanner(): Promise<ScanFunction> {
  const specifier = "@sonar/scan";
  const loaded: unknown = await import(specifier).catch(() => null);
  const module = asRecord(loaded);
  const candidates = [module["scan"], asRecord(module["default"])["scan"], module["default"]];
  const found = candidates.find((candidate) => typeof candidate === "function");
  if (found === undefined) throw new Unavailable("@sonar/scan is not installed or has no scan function");
  return found as ScanFunction;
}

async function scanWithPackage(worktree: Worktree, properties: Readonly<Record<string, string>>, config: SonarConfig): Promise<void> {
  const scan = await loadScanner();
  const previous = process.cwd();
  process.chdir(worktree.path);
  try {
    await scan({ serverUrl: config.serverUrl, token: config.token, options: { ...properties } });
  } finally {
    process.chdir(previous);
  }
}

async function readReportTaskId(worktree: Worktree): Promise<string | null> {
  try {
    const text = await readFile(path.join(worktree.path, ".scannerwork", "report-task.txt"), "utf8");
    const line = text.split(/\r?\n/).find((entry) => entry.startsWith("ceTaskId="));
    const id = line?.slice("ceTaskId=".length).trim() ?? "";
    return id === "" ? null : id;
  } catch {
    return null;
  }
}

export function defaultSonarPorts(): SonarPorts {
  return {
    fetch: (url, init) => fetch(url, init),
    publish: publishWithGit,
    scan: scanWithPackage,
    readTaskId: readReportTaskId,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    pollMs: 5000,
    maxPolls: 72,
  };
}

function scannerProperties(config: SonarConfig, worktree: Worktree, pullRequest: number): Record<string, string> {
  return {
    "sonar.host.url": config.serverUrl,
    "sonar.organization": config.organization,
    "sonar.projectKey": config.projectKey,
    "sonar.sources": ".",
    "sonar.exclusions": "**/node_modules/**,.afterimage/**,runs/**,.scannerwork/**",
    "sonar.pullrequest.key": String(pullRequest),
    "sonar.pullrequest.branch": worktree.branch,
    "sonar.pullrequest.base": config.baseBranch,
  };
}

class SonarClient {
  readonly #ports: SonarPorts;
  readonly #config: SonarConfig;

  constructor(ports: SonarPorts, config: SonarConfig) {
    this.#ports = ports;
    this.#config = config;
  }

  async get(endpoint: string, query: Readonly<Record<string, string>>): Promise<Record<string, unknown>> {
    const url = `${this.#config.serverUrl}${endpoint}?${new URLSearchParams(query).toString()}`;
    const response = await this.#ports.fetch(url, { headers: { Authorization: `Bearer ${this.#config.token}` } });
    if (!response.ok) throw new Unavailable(`SonarCloud ${endpoint} answered ${response.status}`);
    return asRecord(await response.json());
  }

  /** Polls the compute-engine task until it ends and returns the analysis id. */
  async analysisOf(taskId: string): Promise<string> {
    for (let poll = 0; poll < this.#ports.maxPolls; poll++) {
      const task = asRecord((await this.get("/api/ce/task", { id: taskId }))["task"]);
      const status = asText(task["status"]);
      if (status === "SUCCESS") return this.#analysisId(task);
      if (status === "FAILED" || status === "CANCELED") throw new Unavailable(`the analysis task ${status.toLowerCase()}`);
      await this.#ports.sleep(this.#ports.pollMs);
    }
    throw new Unavailable("the analysis task did not finish in time");
  }

  #analysisId(task: Record<string, unknown>): string {
    const id = asText(task["analysisId"]);
    if (id === "") throw new Unavailable("the finished task carries no analysis id");
    return id;
  }

  async status(analysisId: string): Promise<{ status: string; conditions: GateCondition[] }> {
    const project = asRecord((await this.get("/api/qualitygates/project_status", { analysisId }))["projectStatus"]);
    const conditions = asList(project["conditions"]).map((entry): GateCondition => {
      const item = asRecord(entry);
      return {
        metric: asText(item["metricKey"]),
        status: asText(item["status"]),
        actual: asText(item["actualValue"]) || null,
        threshold: asText(item["errorThreshold"]) || null,
      };
    });
    return { status: asText(project["status"]), conditions };
  }

  async issues(pullRequest: number): Promise<GateIssue[]> {
    const query = { componentKeys: this.#config.projectKey, pullRequest: String(pullRequest), resolved: "false", ps: "100" };
    return asList((await this.get("/api/issues/search", query))["issues"]).map((entry): GateIssue => {
      const item = asRecord(entry);
      return {
        key: asText(item["key"]),
        rule: asText(item["rule"]),
        severity: asText(item["severity"]),
        message: asText(item["message"]),
        component: asText(item["component"]),
        line: asNumber(item["line"]),
      };
    });
  }
}

function redact(message: string, token: string): string {
  return token === "" ? message : message.split(token).join("***");
}

async function analyse(config: SonarConfig, ports: SonarPorts, input: GateInput): Promise<GateResult> {
  const pullRequest = await ports.publish(input.worktree, input.title, config);
  await ports.scan(input.worktree, scannerProperties(config, input.worktree, pullRequest), config);
  const taskId = await ports.readTaskId(input.worktree);
  if (taskId === null) throw new Unavailable("the scanner left no ceTaskId in .scannerwork/report-task.txt");
  const client = new SonarClient(ports, config);
  const verdict = await client.status(await client.analysisOf(taskId));
  const issues = await client.issues(pullRequest);
  if (verdict.status === "OK") return { status: "passed", conditions: verdict.conditions, issues };
  if (verdict.status === "ERROR") return { status: "failed", conditions: verdict.conditions, issues };
  throw new Unavailable(`the quality gate status was "${verdict.status}", not OK or ERROR`);
}

/**
 * SonarCloud quality gate on a pull request. It publishes only when `AFTERIMAGE_PUBLISH=1` and
 * returns `passed` only after the API said OK. Any missing piece is `unavailable`, with the reason.
 */
export function sonarCloudGate(
  env: Readonly<Record<string, string | undefined>> = process.env,
  ports: SonarPorts = defaultSonarPorts(),
): QualityGate {
  const configured = sonarConfigFromEnv(env);
  return {
    async check(input: GateInput): Promise<GateResult> {
      if ("missing" in configured) {
        return { status: "unavailable", reason: `not configured: ${configured.missing.join(", ")} not set` };
      }
      const { config } = configured;
      if (!config.publish) {
        return { status: "unavailable", reason: "AFTERIMAGE_PUBLISH is not 1: nothing was pushed or scanned" };
      }
      try {
        return await analyse(config, ports, input);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { status: "unavailable", reason: redact(message, config.token) };
      }
    },
  };
}

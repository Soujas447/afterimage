import { CommandSubagentRunner, LocalSandbox } from "@future-agi/omega-core";
import type { SubagentProfile } from "@future-agi/omega-core";
import { asNumber, asRecord, asText } from "./json.ts";
import type { JsonValue } from "./types.ts";

/** Exit status Tirion uses for a failure that is worth retrying later (lost connection, usage limit). */
export const EXIT_TEMPORARY_FAILURE = 75;

const PASSED_THROUGH = [
  "PATH",
  "USERPROFILE",
  "HOME",
  "LOCALAPPDATA",
  "APPDATA",
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
  "TEMP",
];
const DEFERRED_PATTERN = /usage[\s_-]?limit|rate[\s_-]?limit|lost[\s_-]?connection|connection[\s_-]?(lost|reset)|quota/i;

export interface RepairRequest {
  /** The task, written to Tirion's standard input. */
  readonly task: string;
  /** The git worktree Tirion edits; it is also the sandbox root. */
  readonly worktree: string;
  readonly timeoutSeconds: number;
  /** A session of an earlier attempt to continue, so Tirion keeps what it already learned. */
  readonly resumeSession?: string;
}

/** `deferred` means try again later; it is not a failed repair. */
export interface RepairResult {
  readonly status: "completed" | "failed" | "deferred";
  readonly sessionId: string | null;
  readonly outcome: string;
  readonly exitClassification: string;
  readonly finalText: string;
  readonly usage: JsonValue;
  readonly exitCode: number;
}

/** Whatever turns a task into edits in a worktree. Tirion in production. */
export interface Repairer {
  repair(request: RepairRequest): Promise<RepairResult>;
}

export interface TirionOptions {
  /** The executable; `tirion` on PATH when absent. */
  readonly command?: string;
  /** Arguments placed before Tirion's own, such as a script when `command` is an interpreter. */
  readonly leadingArgs?: readonly string[];
  /** A directory put first on the PATH the child sees. */
  readonly extraPath?: string;
  /** Where the passed-through variables come from; `process.env` when absent. */
  readonly source?: Readonly<Record<string, string | undefined>>;
  /** A saved Tirion provider profile for this run, instead of the one Build uses. */
  readonly providerProfile?: string;
}

/** Reads `AFTERIMAGE_TIRION`, `AFTERIMAGE_TIRION_PATH` and `AFTERIMAGE_TIRION_PROFILE`. */
export function tirionOptionsFromEnv(env: Readonly<Record<string, string | undefined>>): TirionOptions {
  const command = env["AFTERIMAGE_TIRION"];
  const extraPath = env["AFTERIMAGE_TIRION_PATH"];
  const providerProfile = env["AFTERIMAGE_TIRION_PROFILE"];
  return {
    ...(command === undefined || command === "" ? {} : { command }),
    ...(extraPath === undefined || extraPath === "" ? {} : { extraPath }),
    ...(providerProfile === undefined || providerProfile === "" ? {} : { providerProfile }),
    source: env,
  };
}

function lookup(source: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
  const wanted = name.toUpperCase();
  const key = Object.keys(source).find((candidate) => candidate.toUpperCase() === wanted);
  return key === undefined ? undefined : source[key];
}

/** The whole environment Tirion gets: nine variables and DO_NOT_TRACK. Nothing else is inherited. */
export function childEnvironment(
  source: Readonly<Record<string, string | undefined>>,
  extraPath?: string,
): Record<string, string> {
  const env: Record<string, string> = { DO_NOT_TRACK: "1" };
  for (const name of PASSED_THROUGH) {
    const value = lookup(source, name);
    if (value !== undefined) env[name] = value;
  }
  if (extraPath !== undefined && extraPath !== "") {
    const separator = process.platform === "win32" ? ";" : ":";
    env["PATH"] = [extraPath, env["PATH"]].filter((part) => part !== undefined && part !== "").join(separator);
  }
  return env;
}

export function tirionArguments(timeoutSeconds: number, providerProfile?: string, resumeSession?: string): string[] {
  const provider = providerProfile === undefined ? [] : ["--build-provider-profile", providerProfile];
  const resume = resumeSession === undefined ? [] : ["--resume", resumeSession];
  return [
    ...provider,
    ...resume,
    "--prompt",
    "-",
    "--access",
    "workspace",
    "--prompt-permission-mode",
    "fail-on-ask",
    "--format",
    "result-json",
    "--timeout",
    String(timeoutSeconds),
  ];
}

interface ParsedResult {
  readonly sessionId: string | null;
  readonly outcome: string;
  readonly exitClassification: string;
  readonly finalText: string;
  readonly usage: JsonValue;
}

function describeOutcome(outcome: unknown): string {
  const { status, reason } = asRecord(outcome);
  return [asText(status), asText(reason)].filter((part) => part !== "").join(": ");
}

function summariseUsage(usage: unknown): JsonValue {
  const turn = asRecord(asRecord(usage)["turn"]);
  const pick = (name: string): JsonValue => asNumber(turn[name]);
  return {
    inputTokens: pick("input_tokens"),
    outputTokens: pick("output_tokens"),
    estimatedUsdMicros: pick("estimated_usd_micros"),
    subscriptionCoveredUsdMicros: pick("subscription_covered_usd_micros"),
  };
}

/** Tirion prints one JSON object; take the last line that is one, so a stray warning does not hide it. */
export function parseTirionResult(stdout: string): ParsedResult | null {
  const lines = stdout.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("{"));
  for (const line of [...lines].reverse()) {
    try {
      const value = asRecord(JSON.parse(line));
      if (typeof value["session_id"] !== "string" && !("outcome" in value)) continue;
      return {
        sessionId: typeof value["session_id"] === "string" ? value["session_id"] : null,
        outcome: describeOutcome(value["outcome"]),
        exitClassification: asText(value["exit_classification"]),
        finalText: asText(value["final_text"]),
        usage: summariseUsage(value["usage"]),
      };
    } catch {
      continue;
    }
  }
  return null;
}

/** Usage limits and lost connections are deferred, never counted as a failed repair. */
export function classifyRepair(exitCode: number, parsed: ParsedResult | null, stderr: string): RepairResult["status"] {
  if (exitCode === EXIT_TEMPORARY_FAILURE) return "deferred";
  const evidence = parsed === null ? stderr : `${parsed.exitClassification} ${parsed.outcome}`;
  if (DEFERRED_PATTERN.test(evidence)) return "deferred";
  return exitCode === 0 && parsed !== null && parsed.outcome.startsWith("completed") ? "completed" : "failed";
}

/** Runs Tirion headlessly in a worktree through Omega's `CommandSubagentRunner`. */
export class TirionRepairer implements Repairer {
  readonly #options: TirionOptions;
  readonly #runner = new CommandSubagentRunner();

  constructor(options: TirionOptions = {}) {
    this.#options = options;
  }

  async repair(request: RepairRequest): Promise<RepairResult> {
    const { command = "tirion", leadingArgs = [], extraPath, source = process.env, providerProfile } = this.#options;
    const profile: SubagentProfile = {
      id: "tirion",
      name: "tirion",
      runtime: "code-agent",
      command,
      args: [...leadingArgs, ...tirionArguments(request.timeoutSeconds, providerProfile, request.resumeSession)],
    };
    const sandbox = new LocalSandbox({ mode: "local", root: request.worktree, inheritEnv: false });
    try {
      const run = await this.#runner.run({
        task: "AFTERIMAGE repair",
        profile,
        sandbox,
        stdin: request.task,
        env: childEnvironment(source, extraPath),
        timeoutMs: (request.timeoutSeconds + 60) * 1000,
      });
      const parsed = parseTirionResult(run.stdout);
      const status = run.timedOut ? "failed" : classifyRepair(run.exitCode, parsed, run.stderr);
      return {
        status,
        sessionId: parsed?.sessionId ?? null,
        outcome: run.timedOut ? "timed out" : (parsed?.outcome ?? `no result (exit ${run.exitCode})`),
        exitClassification: parsed?.exitClassification ?? "",
        finalText: parsed?.finalText ?? "",
        usage: parsed?.usage ?? null,
        exitCode: run.exitCode,
      };
    } finally {
      await sandbox.dispose();
    }
  }
}

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { executable } from "./executable.ts";
import { asList, asNumber, asRecord, asText } from "./json.ts";
import { childEnvironment } from "./tirion.ts";
import type { TirionOptions } from "./tirion.ts";

const TOOL_TIMEOUT_MS = 2 * 60 * 1000;

/** One secret Tirion's scanner found. It names the rule and place, never the value. */
export interface SecretFinding {
  readonly path: string;
  readonly line: number | null;
  /** Tirion's rule id, such as `stripe-api-key`. */
  readonly rule: string;
  /** The SonarQube rule the detector comes from, such as `S6732`. */
  readonly rspec: string;
  readonly name: string;
}

/** `unavailable` means the scan did not run or its output could not be read: nothing was checked. */
export interface SecretScan {
  readonly outcome: "clean" | "findings" | "unavailable";
  readonly findings: readonly SecretFinding[];
  readonly detail: string;
  /** Files the scanner opened but could not read, such as one in UTF-16. Nothing is known about them. */
  readonly unread?: readonly string[];
}

/** The programs Tirion offers besides repair: its SonarQube secret scanner and its session export. */
export interface TirionTools {
  scanSecrets(dir: string): Promise<SecretScan>;
  /** Writes the session's transcript as one self-contained HTML file. True when the file was written. */
  exportSession(workspace: string, sessionId: string, htmlFile: string): Promise<boolean>;
}

function toFinding(value: unknown): SecretFinding {
  const entry = asRecord(value);
  return {
    path: asText(entry["path"]),
    line: asNumber(entry["line"]),
    rule: asText(entry["rule_id"]),
    rspec: asText(entry["rspec_key"]),
    name: asText(entry["name"]),
  };
}

function unavailable(detail: string): SecretScan {
  return { outcome: "unavailable", findings: [], detail };
}

/** The files that made a scan incomplete, or null when the scanner does not account for all of them. */
function unreadFiles(data: Record<string, unknown>): string[] | null {
  const paths = asList(data["diagnostics"])
    .map(asRecord)
    .filter((entry) => entry["skipped"] === false)
    .map((entry) => asText(entry["path"]))
    .filter((file) => file !== "");
  return paths.length > 0 && paths.length === asNumber(data["incomplete_files"]) ? paths : null;
}

/** Reads `tirion secrets scan --json`. Exit 0 is clean and exit 1 has findings or files it could not read; anything else did not scan. */
export function parseSecretScan(stdout: string, exitCode: number): SecretScan {
  let data: Record<string, unknown>;
  try {
    data = asRecord(asRecord(JSON.parse(stdout))["data"]);
  } catch {
    return unavailable(`the scanner printed no JSON (exit ${exitCode})`);
  }
  const outcome = asText(data["outcome"]);
  const findings = asList(data["findings"]).map(toFinding);
  const scanned = asNumber(data["scanned_files"]) ?? 0;
  if (outcome === "clean" && exitCode === 0) return { outcome: "clean", findings: [], detail: `${scanned} files scanned, no secret found` };
  if (outcome === "findings" && findings.length > 0) {
    return { outcome: "findings", findings, detail: `${findings.length} secret(s) found in ${scanned} files scanned` };
  }
  const unread = outcome === "incomplete" && exitCode === 1 && findings.length === 0 ? unreadFiles(data) : null;
  if (unread !== null) return { outcome: "clean", findings: [], unread, detail: `${scanned} files scanned, no secret found; not readable: ${unread.join(", ")}` };
  return unavailable(`the scanner reported "${outcome}" with exit ${exitCode}`);
}

/** The scan as it bears on a change: a touched file the scanner could not read means the change was not scanned. */
export function scanOfChange(scan: SecretScan, files: readonly string[]): SecretScan {
  const touched = new Set(files.map((file) => file.replaceAll("\\", "/")));
  const missed = (scan.unread ?? []).filter((file) => touched.has(file.replaceAll("\\", "/")));
  return missed.length === 0 ? scan : unavailable(`the scanner could not read ${missed.join(", ")}, which the change touches`);
}

/** Findings in the files a change touched. Secrets already in the base are not the repair's doing. */
export function findingsIn(scan: SecretScan, files: readonly string[]): SecretFinding[] {
  const touched = new Set(files.map((file) => file.replaceAll("\\", "/")));
  return scan.findings.filter((finding) => touched.has(finding.path.replaceAll("\\", "/")));
}

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs Tirion's own subcommands with the same nine-variable environment as a repair. */
export class TirionCli implements TirionTools {
  readonly #options: TirionOptions;

  constructor(options: TirionOptions = {}) {
    this.#options = options;
  }

  #run(args: readonly string[]): Promise<Run> {
    const { command, leadingArgs = [], extraPath, source = process.env } = this.#options;
    const options = { env: childEnvironment(source, extraPath), timeout: TOOL_TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
    return new Promise((resolve) => {
      let program: string;
      try {
        program = command ?? executable("tirion");
      } catch (error) {
        resolve({ code: -1, stdout: "", stderr: String(error) });
        return;
      }
      execFile(program, [...leadingArgs, ...args], options, (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ code, stdout, stderr });
      });
    });
  }

  async scanSecrets(dir: string): Promise<SecretScan> {
    const run = await this.#run(["secrets", "scan", dir, "--json", "--no-progress"]);
    const scan = parseSecretScan(run.stdout, run.code);
    return scan.outcome === "unavailable" && run.stderr !== "" ? unavailable(`${scan.detail}: ${run.stderr.trim().slice(0, 300)}`) : scan;
  }

  async exportSession(workspace: string, sessionId: string, htmlFile: string): Promise<boolean> {
    const run = await this.#run(["-C", workspace, "sessions", "export", sessionId, "--html", "--output", htmlFile, "--json"]);
    return run.code === 0 && existsSync(htmlFile);
  }
}

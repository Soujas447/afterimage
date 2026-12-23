import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { sonarCloudGate } from "./crew/gate.ts";
import { verifyLedger } from "./crew/ledger.ts";
import { runNight } from "./crew/night.ts";
import type { NightSummary } from "./crew/night.ts";
import { confine, recordedTarget } from "./crew/paths.ts";
import { RunStore } from "./crew/store.ts";
import { TirionRepairer, tirionOptionsFromEnv } from "./crew/tirion.ts";
import { TirionCli } from "./crew/tirionTools.ts";
import { writeReport } from "./report/report.ts";
import { createUiServer, listenUi } from "./server/server.ts";

const USAGE = [
  "usage:",
  "  night --target <dir> --hours <n> [--run <dir>]",
  "  resume --run <dir> [--hours <n>]",
  "  investigate --target <dir> --once [--run <dir>]",
  "  verify-ledger --run <dir>",
  "  report --run <dir>",
  "  ui --run <dir> [--port <n>]",
].join("\n");

const ONE_PASS_HOURS = 24;

/** The checkout this CLI belongs to. Targets must live inside it, and runs inside its `runs` folder. */
const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNS = path.join(PROJECT, "runs");

/** A run folder named on the command line, confined to `runs/`. */
function runDirFrom(given: string | undefined): string {
  if (given === undefined) return path.join(RUNS, new Date().toISOString().replaceAll(/[:.]/g, "-"));
  return confine(RUNS, path.isAbsolute(given) ? given : path.resolve(given));
}

/** A target named on the command line or in a run's state, confined to this checkout. */
function targetFrom(given: string): string {
  return confine(PROJECT, path.isAbsolute(given) ? given : path.resolve(given));
}

function print(summary: NightSummary): void {
  console.log(`run ${summary.runId} closed at ${summary.closed}`);
  console.log(`  rounds ${summary.rounds}, findings ${summary.findings}, investigated ${summary.investigated}`);
  console.log(`  verified ${summary.verified}, left for a person ${summary.review}, deferred ${summary.deferred}`);
  console.log(`  evidence in ${summary.runDir}`);
  console.log(`  morning report ${writeReport(summary.runDir)}`);
}

/** Omega memory's book of lessons: AFTERIMAGE_LESSONS, or one kept in this checkout's `.afterimage/`. */
function lessonBook(env: Readonly<Record<string, string | undefined>>): string {
  const given = env["AFTERIMAGE_LESSONS"];
  return given === undefined || given === "" ? path.join(PROJECT, ".afterimage", "lessons.json") : path.resolve(given);
}

function start(target: string, runDir: string, hours: number | undefined, once: boolean): Promise<NightSummary> {
  return runNight({
    target: recordedTarget(process.cwd(), target),
    runDir,
    clock: () => new Date(),
    repairer: new TirionRepairer(tirionOptionsFromEnv(process.env)),
    critic: new TirionRepairer(tirionOptionsFromEnv(process.env)),
    merger: new TirionRepairer(tirionOptionsFromEnv(process.env)),
    lessons: lessonBook(process.env),
    tools: new TirionCli(tirionOptionsFromEnv(process.env)),
    gate: sonarCloudGate(process.env),
    once,
    ...(hours === undefined ? {} : { hours }),
  });
}

function parseHours(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours <= 0) throw new Error(`--hours must be a positive number, not ${text}`);
  return hours;
}

function verify(runDir: string): number {
  const file = path.join(runDir, "ledger.jsonl");
  if (!existsSync(file)) {
    console.error(`no ledger at ${file}`);
    return 2;
  }
  const result = verifyLedger(file);
  console.log(`${result.records} records, ${result.ok ? "chain intact" : "chain BROKEN"}`);
  for (const problem of result.problems) console.log(`  ${problem}`);
  return result.ok ? 0 : 1;
}

async function resume(runDir: string, hours: number | undefined): Promise<number> {
  const statePath = path.join(runDir, "state.json");
  if (!existsSync(statePath)) throw new Error(`no run state at ${statePath}`);
  print(await start(targetFrom(RunStore.load(statePath).state.target), runDir, hours, false));
  return 0;
}

function parsePort(text: string | undefined): number {
  const port = Number(text ?? "4173");
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port must be 0 to 65535, not ${text}`);
  return port;
}

function requireRun(given: string | undefined, command: string): string {
  if (given === undefined) throw new Error(`${command} needs --run`);
  return runDirFrom(given);
}

/** Serves one run read-only on 127.0.0.1 until the process is stopped. */
async function serve(runDir: string, port: number): Promise<number> {
  const server = createUiServer({
    runDir,
    uiDir: path.join(PROJECT, "ui"),
    fontsDir: path.join(PROJECT, "node_modules", "@fontsource-variable"),
  });
  console.log(`AFTERIMAGE for ${runDir} at ${await listenUi(server, port)}`);
  return 0;
}

async function run(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      target: { type: "string" },
      hours: { type: "string" },
      run: { type: "string" },
      once: { type: "boolean", default: false },
      port: { type: "string" },
    },
  });
  const hours = parseHours(values.hours);
  switch (command) {
    case "night":
      if (values.target === undefined || hours === undefined) throw new Error("night needs --target and --hours");
      print(await start(targetFrom(values.target), runDirFrom(values.run), hours, false));
      return 0;
    case "investigate":
      if (values.target === undefined || !values.once) throw new Error("investigate needs --target and --once");
      print(await start(targetFrom(values.target), runDirFrom(values.run), hours ?? ONE_PASS_HOURS, true));
      return 0;
    case "resume":
      return resume(requireRun(values.run, "resume"), hours);
    case "verify-ledger":
      return verify(requireRun(values.run, "verify-ledger"));
    case "report":
      console.log(writeReport(requireRun(values.run, "report")));
      return 0;
    case "ui":
      return serve(requireRun(values.run, "ui"), parsePort(values.port));
    default:
      console.error(USAGE);
      return 2;
  }
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

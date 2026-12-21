import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { sonarCloudGate } from "./crew/gate.ts";
import { verifyLedger } from "./crew/ledger.ts";
import { runNight } from "./crew/night.ts";
import type { NightSummary } from "./crew/night.ts";
import { confine } from "./crew/paths.ts";
import { RunStore } from "./crew/store.ts";
import { TirionRepairer, tirionOptionsFromEnv } from "./crew/tirion.ts";

const USAGE = [
  "usage:",
  "  night --target <dir> --hours <n> [--run <dir>]",
  "  resume --run <dir> [--hours <n>]",
  "  investigate --target <dir> --once [--run <dir>]",
  "  verify-ledger --run <dir>",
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
}

function start(target: string, runDir: string, hours: number | undefined, once: boolean): Promise<NightSummary> {
  return runNight({
    target,
    runDir,
    clock: () => new Date(),
    repairer: new TirionRepairer(tirionOptionsFromEnv(process.env)),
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

async function run(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      target: { type: "string" },
      hours: { type: "string" },
      run: { type: "string" },
      once: { type: "boolean", default: false },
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
      if (values.run === undefined) throw new Error("resume needs --run");
      return resume(runDirFrom(values.run), hours);
    case "verify-ledger":
      if (values.run === undefined) throw new Error("verify-ledger needs --run");
      return verify(runDirFrom(values.run));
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

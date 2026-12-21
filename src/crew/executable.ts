import { existsSync, statSync } from "node:fs";
import path from "node:path";

/** Raised when a required program is not installed where it can be found. */
export class ExecutableNotFoundError extends Error {
  constructor(name: string) {
    super(`${name} was not found on PATH`);
    this.name = "ExecutableNotFoundError";
  }
}

export interface ExecutableLookup {
  readonly pathVariable: string;
  readonly platform: NodeJS.Platform;
}

function candidates(name: string, dir: string, platform: NodeJS.Platform): string[] {
  const base = path.join(dir, name);
  return platform === "win32" ? [`${base}.exe`, `${base}.cmd`] : [base];
}

function isFile(location: string): boolean {
  return existsSync(location) && statSync(location).isFile();
}

/**
 * Finds `name` once and returns its absolute path, so later launches never search PATH again.
 * Only absolute PATH entries count: a relative entry would depend on the working directory.
 */
export function findExecutable(name: string, lookup: ExecutableLookup): string {
  const dirs = lookup.pathVariable.split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  for (const dir of dirs) {
    const found = candidates(name, dir, lookup.platform).find(isFile);
    if (found !== undefined) return found;
  }
  throw new ExecutableNotFoundError(name);
}

const resolved = new Map<string, string>();

/** The absolute path of `name` on this machine, looked up once per process. */
export function executable(name: string): string {
  const known = resolved.get(name);
  if (known !== undefined) return known;
  const found = findExecutable(name, { pathVariable: process.env["PATH"] ?? "", platform: process.platform });
  resolved.set(name, found);
  return found;
}

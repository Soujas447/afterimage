import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

/** Raised when a path given from outside would reach beyond the folder it is allowed in. */
export class PathOutsideRootError extends Error {
  constructor(candidate: string, root: string) {
    super(`${candidate} is outside ${root}`);
    this.name = "PathOutsideRootError";
  }
}

/** The real location of a path, following symbolic links where it exists so far. */
function realLocation(location: string): string {
  let existing = location;
  const missing: string[] = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    missing.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(realpathSync.native(existing), ...missing);
}

/**
 * Resolves `candidate` against `root` and returns it only if it stays inside `root`, symbolic
 * links included. Use it for every path that arrives from the command line or from stored data.
 */
export function confine(root: string, candidate: string): string {
  const base = realLocation(path.resolve(root));
  const resolved = realLocation(path.resolve(base, candidate));
  const inside = resolved === base || resolved.startsWith(base + path.sep);
  if (!inside) throw new PathOutsideRootError(candidate, base);
  return resolved;
}

const IDENTIFIER = /^[a-z0-9][a-z0-9-]{0,127}$/;

/** An identifier that becomes a file or folder name: lower-case letters, digits and hyphens only. */
export function safeIdentifier(value: string): string {
  if (!IDENTIFIER.test(value)) throw new Error(`${JSON.stringify(value)} is not a safe identifier`);
  return value;
}

/**
 * A target as a run records it: relative to `cwd` when it lies inside it, so a run log carries no
 * local user path. Resume resolves it against the same directory.
 */
export function recordedTarget(cwd: string, target: string): string {
  const relative = path.relative(cwd, target);
  return relative === "" || relative.startsWith("..") || path.isAbsolute(relative) ? target : relative;
}

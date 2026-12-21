import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function withoutLeadingSlashes(text: string): string {
  let start = 0;
  while (start < text.length && (text[start] === "/" || text[start] === "\\")) start += 1;
  return text.slice(start);
}

/**
 * The file `relative` names inside `root`, or null when it would leave `root`. Absolute paths, drive
 * letters, `..` segments, backslashes and NUL bytes are all refused by the same containment check.
 */
export function resolveInside(root: string, relative: string): string | null {
  if (relative.includes("\0")) return null;
  const base = path.resolve(root);
  const target = path.resolve(base, withoutLeadingSlashes(relative));
  const climb = path.relative(base, target);
  if (climb === "" || climb.startsWith("..") || path.isAbsolute(climb)) return null;
  return target;
}

export interface StaticFile {
  readonly type: string;
  readonly body: Buffer;
}

/** A regular file of a known type under `root`, or null. */
export async function readStatic(root: string, relative: string): Promise<StaticFile | null> {
  const file = resolveInside(root, relative);
  const type = file === null ? undefined : TYPES[path.extname(file).toLowerCase()];
  if (file === null || type === undefined) return null;
  try {
    if (!(await stat(file)).isFile()) return null;
    return { type, body: await readFile(file) };
  } catch {
    return null;
  }
}

/** Maps `/fonts/<family>/<file>` onto `<fontsDir>/<family>/files/<file>`. */
export function fontPath(relative: string): string | null {
  const match = /^\/fonts\/([A-Za-z0-9-]+)\/([A-Za-z0-9.-]+\.woff2)$/.exec(relative);
  return match === null ? null : `${match[1]}/files/${match[2]}`;
}

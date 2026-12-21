import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { compareText } from "../compare.ts";
import { indexSource } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";

const SOURCE_FILE = /\.(ts|js|mjs)$/;
const TEST_FILE = /\.test\.(ts|js|mjs)$/;
const TARGET_ADAPTER = /^afterimage\.target\./;

function isSkippedDirectory(name: string): boolean {
  return name === "node_modules" || name.startsWith(".");
}

function isWantedFile(name: string): boolean {
  return SOURCE_FILE.test(name) && !TARGET_ADAPTER.test(name);
}

async function listFiles(root: string, relative: string): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  entries.sort((a, b) => compareText(a.name, b.name));
  const found: string[] = [];
  for (const entry of entries) {
    const rel = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory() && !isSkippedDirectory(entry.name)) {
      found.push(...(await listFiles(root, rel)));
    } else if (entry.isFile() && isWantedFile(entry.name)) {
      found.push(rel);
    }
  }
  return found;
}

/** Parses every scannable file under the root, in path order. Nothing is executed. */
export async function scanUnits(root: string): Promise<SourceUnit[]> {
  const files = await listFiles(root, "");
  return Promise.all(
    files.map(async (rel) => {
      const text = await readFile(path.join(root, ...rel.split("/")), "utf8");
      return indexSource(rel, text, TEST_FILE.test(rel));
    }),
  );
}

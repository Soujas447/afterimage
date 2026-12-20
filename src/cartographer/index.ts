import path from "node:path";
import { buildTypeIndex } from "./effects.ts";
import { compareHandlers, findHandlers } from "./handlers.ts";
import { inferInvariants } from "./invariants.ts";
import { scanUnits } from "./scan.ts";
import type { RepoModel } from "../model/types.ts";

export { mergeInvariants } from "./merge.ts";

/**
 * Statically maps a repository: handlers, what they emit, write, guard and call, and the
 * invariants that evidence in the source suggests. The target is parsed, never imported or run.
 */
export async function mapRepository(root: string): Promise<RepoModel> {
  const resolved = path.resolve(root);
  const units = await scanUnits(resolved);
  const sources = units.filter((unit) => !unit.isTest);
  const types = buildTypeIndex(sources);
  const handlers = sources
    .flatMap((unit) => findHandlers(unit, types))
    .sort(compareHandlers);
  return {
    root: resolved,
    handlers,
    invariants: inferInvariants(units, handlers),
    filesScanned: units.length,
  };
}

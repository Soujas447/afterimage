/** Child process for the SIGKILL test: runs an investigation whose repairer hangs mid-delegate. TEST DOUBLE. */
import { runInvestigation } from "./investigation.ts";
import { TestDoubleRepairer, fixtureDeps, loadFinding } from "./testdouble.ts";
import { headRevision } from "./worktree.ts";
import os from "node:os";
import path from "node:path";
import { confine } from "./paths.ts";

const root = confine(os.tmpdir(), process.argv[2] ?? "");
const repairer = new TestDoubleRepairer("hangs", () => process.stdout.write("DELEGATING\n"));
const deps = await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")));
await runInvestigation(deps, loadFinding(root));

/** Child process for the SIGKILL test: runs an investigation whose repairer hangs mid-delegate. TEST DOUBLE. */
import { runInvestigation } from "./investigation.ts";
import { TestDoubleRepairer, fixtureDeps, loadFinding } from "./testdouble.ts";
import { headRevision } from "./worktree.ts";
import path from "node:path";

const root = process.argv[2] ?? "";
const repairer = new TestDoubleRepairer("hangs", () => process.stdout.write("DELEGATING\n"));
const deps = await fixtureDeps(root, repairer, await headRevision(path.join(root, "repo")));
await runInvestigation(deps, loadFinding(root));

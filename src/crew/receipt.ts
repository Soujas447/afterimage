import { FileOmegaProofReceiptStore, createOmegaEvidenceProofReceipt } from "@future-agi/omega-core";
import type { OmegaEvidenceProofReceipt, OmegaProofReceiptRecord, OmegaProofReceiptStatus } from "@future-agi/omega-core";
import type { RepairStatus, StageResult } from "./types.ts";

type Checked = "test" | "gate" | "replay" | "challenge";

/** What the secret scan left for this commit, as `secrets.json` records it. */
export interface SecretsVerdict {
  readonly commit: string;
  readonly outcome: string;
  readonly detail: string;
  readonly blocking: number;
}

export interface ReceiptInput {
  readonly investigationId: string;
  readonly title: string;
  readonly head: string;
  readonly branch: string;
  readonly repair: RepairStatus;
  readonly attempts: number;
  readonly results: Partial<Record<Checked, StageResult>>;
  readonly secrets: SecretsVerdict | null;
  readonly generatedAt: string;
  readonly evidenceFiles: readonly string[];
  readonly ledgerHashes: readonly string[];
  readonly pullRequestUrl: string | null;
}

const ASSERTIONS: Record<Checked | "secrets", string> = {
  test: "the target's whole test suite passes with the repair, including a new regression test",
  gate: "the SonarQube quality gate passes on the pull request with no new open issue",
  replay: "held-out histories the repairer never saw keep every invariant and agree with the baseline",
  challenge: "histories a second agent proposed to break the repair keep every invariant and agree with the baseline",
  secrets: "Tirion's SonarQube secret rules find no secret in a file the repair touched",
};

interface Check {
  readonly id: string;
  readonly status: OmegaProofReceiptStatus;
  readonly assertions: string[];
  readonly summary: string;
}

/** A check counts only when it ran on the commit the receipt is about. */
function stageCheck(stage: Checked, head: string, result: StageResult | undefined): Check {
  const assertions = [ASSERTIONS[stage]];
  if (result?.commit !== head) return { id: stage, status: "skipped", assertions, summary: "not run on this commit" };
  const status = result.status === "unavailable" ? "skipped" : result.status;
  return { id: stage, status, assertions, summary: result.summary.split("\n")[0] ?? "" };
}

function secretsCheck(head: string, secrets: SecretsVerdict | null): Check {
  const assertions = [ASSERTIONS.secrets];
  if (secrets?.commit !== head) return { id: "secrets", status: "skipped", assertions, summary: "the scan did not run on this commit" };
  if (secrets.outcome === "unavailable") return { id: "secrets", status: "skipped", assertions, summary: secrets.detail };
  return { id: "secrets", status: secrets.blocking > 0 ? "failed" : "passed", assertions, summary: secrets.detail };
}

/** The Omega evidence proof receipt for one settled repair: its independent checks and what backs them. */
export function repairReceipt(input: ReceiptInput): OmegaEvidenceProofReceipt {
  const checks = [
    stageCheck("test", input.head, input.results.test),
    secretsCheck(input.head, input.secrets),
    stageCheck("gate", input.head, input.results.gate),
    stageCheck("replay", input.head, input.results.replay),
    ...(input.results.challenge === undefined ? [] : [stageCheck("challenge", input.head, input.results.challenge)]),
  ];
  return createOmegaEvidenceProofReceipt({
    surface: "afterimage-repair",
    subject: { kind: "repair", id: input.investigationId, ref: input.head, metadata: { title: input.title, branch: input.branch } },
    checks,
    generatedAt: input.generatedAt,
    evidenceRefs: {
      ledger: [...input.ledgerHashes],
      evidence: [...input.evidenceFiles],
      ...(input.pullRequestUrl === null ? {} : { pullRequest: [input.pullRequestUrl] }),
    },
    metrics: { attempts: input.attempts },
    metadata: { repair: input.repair },
  });
}

/** The receipt's outcome in words. A check that did not run is named: it is not a pass. */
export function describeReceipt(record: OmegaProofReceiptRecord): string {
  const skipped = record.receipt.checks.filter((check) => check.status === "skipped").map((check) => check.id);
  if (!record.passed) return `${record.status}, not every check passed`;
  return skipped.length === 0 ? `${record.status}, every check passed` : `${record.status}, but not run: ${skipped.join(", ")}`;
}

/** One receipt per repair and commit: filing it again after a restart keeps the first one. */
export async function fileReceipt(file: string, input: ReceiptInput): Promise<OmegaProofReceiptRecord> {
  const store = new FileOmegaProofReceiptStore(file);
  const id = `afterimage-${input.investigationId}-${input.head.slice(0, 12)}`;
  const existing = await store.get(id);
  if (existing !== undefined) return existing;
  return store.save({
    receipt: repairReceipt(input),
    id,
    source: "afterimage-night",
    tags: ["afterimage", input.repair],
    createdAt: input.generatedAt,
  });
}

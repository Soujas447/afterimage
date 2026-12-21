import type { GateResult } from "../crew/gate.ts";
import type { LedgerRecord } from "../crew/ledger.ts";
import type { RunState } from "../crew/store.ts";
import type { InvestigationState, StageResult } from "../crew/types.ts";
import type { ReplayReport } from "../crew/verify.ts";
import { isTrusted } from "../model/types.ts";
import type { Finding, Invariant } from "../model/types.ts";
import { combinedView } from "../report/combined.ts";
import { buildReport, renderReport } from "../report/report.ts";
import { isEvidenceName, isSafeSegment, isTranscriptName, readEvidence, readReceipts, readRun, transcriptsOf } from "../report/run.ts";
import type { EvidenceName, RunSnapshot } from "../report/run.ts";
import { asSentence, currentResult, repairSteps, repairWords } from "../report/words.ts";
import type { CheckName } from "../report/words.ts";
import { asList, asRecord } from "../crew/json.ts";
import { attemptsOf } from "./attempts.ts";
import { crewView } from "./crew.ts";
import { buildHistoryView } from "./history.ts";
import { groupByHour } from "./overnight.ts";
import { readSettings } from "./settings.ts";
import type { SettingsPorts } from "./settings.ts";

export interface ApiContext {
  readonly runDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly ports: SettingsPorts;
}

/** `body` is sent as JSON, `text` as plain text. */
export type ApiResponse =
  | { readonly status: number; readonly body: unknown }
  | { readonly status: number; readonly text: string }
  | { readonly status: number; readonly transcript: string };

type Handler = (params: readonly string[], ctx: ApiContext) => ApiResponse | Promise<ApiResponse>;

const VERDICT_RANK: Readonly<Record<string, number>> = { confirmed: 0, suspicious: 1, "needs-review": 2 };
const VERDICT_WORDS: Readonly<Record<string, string>> = {
  confirmed: "Confirmed",
  suspicious: "Suspicious",
  "needs-review": "Needs review",
};

/** An own property only, so an id such as `constructor` never finds something inherited. */
function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function notFound(what: string): ApiResponse {
  return { status: 404, body: { error: `${what} not found` } };
}

function ok(body: unknown): ApiResponse {
  return { status: 200, body };
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function chainOf(run: RunSnapshot): { ok: boolean; records: number; problems: readonly string[] } | null {
  return run.verification === null ? null : { ok: run.verification.ok, records: run.verification.records, problems: run.verification.problems };
}

function runSummary(run: RunSnapshot): unknown {
  const state = run.state;
  const investigations = state === null ? [] : Object.values(state.investigations);
  return {
    dir: run.dir,
    exists: run.exists,
    hasState: state !== null,
    hasLedger: run.verification !== null,
    stateProblem: run.stateProblem,
    chain: chainOf(run),
    runId: state?.runId ?? null,
    target: state?.target ?? null,
    started: state?.started ?? null,
    deadline: state?.deadline ?? null,
    closed: state?.closed ?? null,
    rounds: state?.rounds ?? null,
    boots: state?.boots ?? [],
    findings: state === null ? null : Object.keys(state.findings).length,
    experiments: state?.experiments.length ?? null,
    queued: state?.queue.length ?? null,
    investigations: state === null ? null : investigations.length,
    verified: state === null ? null : investigations.filter((inv) => inv.repair === "verified").length,
  };
}

function findingSummary(state: RunState, finding: Finding): unknown {
  const inv = own(state.investigations, finding.id);
  return {
    id: finding.id,
    title: finding.title,
    verdict: finding.verdict,
    invariantId: finding.invariantId,
    events: new Set(finding.history.deliveries.map((delivery) => delivery.event.id)).size,
    deliveries: finding.history.deliveries.length,
    investigated: inv !== undefined,
    stage: inv?.stage ?? null,
    repair: inv?.repair ?? null,
    repairWords: inv === undefined ? "no repair attempted" : repairWords(inv.repair),
    left: state.review.some((item) => item.findingId === finding.id) ? "for a person" : null,
  };
}

function ranked(state: RunState): Finding[] {
  return Object.values(state.findings).sort(
    (a, b) => (VERDICT_RANK[a.verdict] ?? 3) - (VERDICT_RANK[b.verdict] ?? 3),
  );
}

function sentenceFor(state: RunState, finding: Finding): string {
  const inv = own(state.investigations, finding.id);
  const verdict = VERDICT_WORDS[finding.verdict] ?? "Not recorded";
  const tail = inv === undefined ? "No repair was attempted." : `Repair: ${repairWords(inv.repair)}.`;
  return `${verdict}: ${asSentence(finding.title)} ${tail}`;
}

function overview(run: RunSnapshot): ApiResponse {
  const { state } = run;
  const report = buildReport(run);
  const open = state === null ? [] : ranked(state).filter((finding) => own(state.investigations, finding.id)?.repair !== "verified");
  const top = open[0];
  return ok({
    run: runSummary(run),
    top:
      state === null || top === undefined
        ? null
        : { id: top.id, sentence: sentenceFor(state, top), history: buildHistoryView(top, state.invariants) },
    needsPerson: report.needsPerson,
    tools: report.tools,
    combined: state === null ? null : combinedView(state),
    humour: report.humour,
    pipeline:
      state === null
        ? []
        : Object.values(state.investigations).map((inv) => ({
            id: inv.id,
            title: own(state.findings, inv.findingId)?.title ?? null,
            verdict: own(state.findings, inv.findingId)?.verdict ?? null,
            repair: inv.repair,
            repairWords: repairWords(inv.repair),
            steps: repairSteps(inv),
            commits: attemptsOf(run.records, inv.id),
          })),
  });
}

function investigationList(run: RunSnapshot): ApiResponse {
  const { state } = run;
  return ok({ run: runSummary(run), findings: state === null ? [] : ranked(state).map((finding) => findingSummary(state, finding)) });
}

function ruleOf(finding: Finding, invariants: readonly Invariant[]): unknown {
  const invariant = invariants.find((candidate) => candidate.id === finding.invariantId);
  if (invariant === undefined) return null;
  return { ...invariant, trusted: isTrusted(invariant) };
}

function byKind(records: readonly LedgerRecord[], id: string, stage: string, kind: LedgerRecord["kind"]): LedgerRecord[] {
  return records.filter((r) => r.investigationId === id && r.stage === stage && r.kind === kind);
}

function stageBlock(inv: InvestigationState | undefined, stage: CheckName): { result: StageResult | null; current: boolean } {
  const result = inv?.results[stage];
  if (result === undefined || inv === undefined) return { result: null, current: false };
  return { result, current: currentResult(inv, stage) !== undefined };
}

function investigationBody(run: RunSnapshot, state: RunState, finding: Finding): unknown {
  const inv = own(state.investigations, finding.id);
  const evidence = (name: EvidenceName): string | null => readEvidence(run.dir, finding.id, name);
  const records = run.records;
  return {
    id: finding.id,
    title: finding.title,
    verdict: finding.verdict,
    run: runSummary(run),
    investigation:
      inv === undefined
        ? null
        : { stage: inv.stage, repair: inv.repair, repairWords: repairWords(inv.repair), finished: inv.finished, halted: inv.halted, failures: inv.failures, attempts: inv.attempts, head: inv.head },
    left: state.review.some((item) => item.findingId === finding.id),
    rule: ruleOf(finding, state.invariants),
    reproduction: { experiment: finding.minimal, records: records.filter((r) => r.investigationId === finding.id && r.stage === "reproduce") },
    rootCause: {
      facts: byKind(records, finding.id, "diagnose", "fact"),
      inferences: byKind(records, finding.id, "diagnose", "inference"),
      hypotheses: byKind(records, finding.id, "diagnose", "hypothesis"),
    },
    repair: { steps: inv === undefined ? null : repairSteps(inv), diff: evidence("diff.patch") },
    tests: { ...stageBlock(inv, "test"), output: evidence("tests.txt") },
    sonar: { ...stageBlock(inv, "gate"), gate: parseJson(evidence("gate.json")) as GateResult | null },
    replay: { ...stageBlock(inv, "replay"), report: parseJson(evidence("replay.json")) as ReplayReport | null },
    critic: { ...stageBlock(inv, "challenge"), reviews: asList(asRecord(parseJson(evidence("critic.json")))["reviews"]) },
    audit: records.filter((r) => r.investigationId === finding.id),
    attempts: attemptsOf(records, finding.id),
    tirion: { sessions: parseJson(evidence("tirion.json")), transcripts: transcriptsOf(run.dir, finding.id) },
    secrets: parseJson(evidence("secrets.json")),
    receipts: readReceipts(run.dir).filter((receipt) => receipt.investigationId === finding.id),
    history: buildHistoryView(finding, state.invariants),
  };
}

function investigation(run: RunSnapshot, id: string): ApiResponse {
  const finding = run.state === null ? undefined : own(run.state.findings, id);
  if (run.state === null || finding === undefined) return notFound("finding");
  return ok(investigationBody(run, run.state, finding));
}

function histories(run: RunSnapshot): ApiResponse {
  const { state } = run;
  return ok({ run: runSummary(run), findings: state === null ? [] : ranked(state).map((finding) => findingSummary(state, finding)) });
}

function history(run: RunSnapshot, id: string): ApiResponse {
  const finding = run.state === null ? undefined : own(run.state.findings, id);
  if (run.state === null || finding === undefined) return notFound("finding");
  return ok({ id: finding.id, title: finding.title, verdict: finding.verdict, history: buildHistoryView(finding, run.state.invariants) });
}

function experiments(run: RunSnapshot): ApiResponse {
  const { state } = run;
  const list = state === null ? [] : ranked(state).map((finding) => ({ findingId: finding.id, title: finding.title, experiment: finding.minimal, related: finding.related }));
  return ok({ run: runSummary(run), experiments: list });
}

function repairs(run: RunSnapshot): ApiResponse {
  const { state } = run;
  const list =
    state === null
      ? []
      : Object.values(state.investigations).map((inv) => ({
          id: inv.id,
          title: own(state.findings, inv.findingId)?.title ?? null,
          repair: inv.repair,
          repairWords: repairWords(inv.repair),
          steps: repairSteps(inv),
          attempts: inv.attempts,
          commits: attemptsOf(run.records, inv.id),
          diff: readEvidence(run.dir, inv.id, "diff.patch"),
        }));
  return ok({ run: runSummary(run), repairs: list });
}

function overnight(run: RunSnapshot): ApiResponse {
  return ok({ run: runSummary(run), hours: groupByHour(run.records) });
}

function crew(run: RunSnapshot): ApiResponse {
  return ok({ run: runSummary(run), crew: crewView(run.dir, run.records) });
}

function reportBody(run: RunSnapshot): ApiResponse {
  const report = buildReport(run);
  return ok({ run: runSummary(run), report, markdown: renderReport(report) });
}

function evidenceFile(run: RunSnapshot, id: string, name: string): ApiResponse {
  if (!isSafeSegment(id) || !isEvidenceName(name)) return notFound("evidence");
  const text = readEvidence(run.dir, id, name);
  if (text === null) return notFound("evidence");
  return isTranscriptName(name) ? { status: 200, transcript: text } : { status: 200, text };
}

const ROUTES: readonly { readonly pattern: RegExp; readonly handler: Handler }[] = [
  { pattern: /^\/api\/run$/, handler: (_p, ctx) => ok(runSummary(readRun(ctx.runDir))) },
  { pattern: /^\/api\/overview$/, handler: (_p, ctx) => overview(readRun(ctx.runDir)) },
  { pattern: /^\/api\/investigations$/, handler: (_p, ctx) => investigationList(readRun(ctx.runDir)) },
  { pattern: /^\/api\/investigations\/([^/]+)$/, handler: ([id], ctx) => investigation(readRun(ctx.runDir), id ?? "") },
  { pattern: /^\/api\/histories$/, handler: (_p, ctx) => histories(readRun(ctx.runDir)) },
  { pattern: /^\/api\/histories\/([^/]+)$/, handler: ([id], ctx) => history(readRun(ctx.runDir), id ?? "") },
  { pattern: /^\/api\/experiments$/, handler: (_p, ctx) => experiments(readRun(ctx.runDir)) },
  { pattern: /^\/api\/repairs$/, handler: (_p, ctx) => repairs(readRun(ctx.runDir)) },
  { pattern: /^\/api\/overnight$/, handler: (_p, ctx) => overnight(readRun(ctx.runDir)) },
  { pattern: /^\/api\/crew$/, handler: (_p, ctx) => crew(readRun(ctx.runDir)) },
  { pattern: /^\/api\/report$/, handler: (_p, ctx) => reportBody(readRun(ctx.runDir)) },
  { pattern: /^\/api\/settings$/, handler: async (_p, ctx) => ok(await readSettings(ctx.env, ctx.ports)) },
  { pattern: /^\/api\/evidence\/([^/]+)\/([^/]+)$/, handler: ([id, name], ctx) => evidenceFile(readRun(ctx.runDir), id ?? "", name ?? "") },
];

function decodeAll(parts: readonly string[]): string[] | null {
  try {
    return parts.map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
}

/** Answers one read-only API path. `pathname` is as it came in, still percent-encoded. */
export async function handleApi(pathname: string, ctx: ApiContext): Promise<ApiResponse> {
  for (const route of ROUTES) {
    const match = route.pattern.exec(pathname);
    if (match === null) continue;
    const params = decodeAll(match.slice(1));
    if (params === null) return { status: 400, body: { error: "the path is not valid percent-encoding" } };
    return route.handler(params, ctx);
  }
  return notFound("route");
}

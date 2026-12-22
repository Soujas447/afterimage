import path from "node:path";
import type { LedgerRecord } from "../crew/ledger.ts";
import { writeFileAtomic } from "../crew/store.ts";
import type { RunState } from "../crew/store.ts";
import type { InvestigationState, RepairStatus } from "../crew/types.ts";
import { combinedClaims } from "./combined.ts";
import { readRun } from "./run.ts";
import type { RunSnapshot } from "./run.ts";
import { renderToolUse, toolUse } from "./tools.ts";
import type { ToolUse } from "./tools.ts";
import { asSentence, currentResult, repairWords } from "./words.ts";
import type { CheckName } from "./words.ts";

/** One statement in the report. `refs` are the ledger hashes that support it. */
export interface Claim {
  readonly text: string;
  readonly refs: readonly string[];
  /** The investigation or finding the claim is about, when it is about one. */
  readonly subject: string | null;
}

export interface Report {
  readonly runId: string | null;
  readonly target: string | null;
  readonly started: string | null;
  readonly closed: string | null;
  readonly records: number;
  readonly chain: { readonly ok: boolean; readonly problems: readonly string[] } | null;
  readonly needsPerson: readonly Claim[];
  readonly verified: readonly Claim[];
  /** The verified repairs on one branch, judged as one change. */
  readonly together: readonly Claim[];
  readonly attempted: readonly Claim[];
  readonly unresolved: readonly Claim[];
  readonly wentWrong: readonly Claim[];
  readonly neverRan: readonly Claim[];
  /** What Tirion, SonarQube and Omega did, counted from the run's files. */
  readonly tools: ToolUse;
  /** The report's one light line. */
  readonly humour: string;
  /** The night in a few plain lines, counted from the sections below it. */
  readonly morning: readonly string[];
}

type Section = "needsPerson" | "verified" | "together" | "attempted" | "unresolved" | "wentWrong" | "neverRan";
type Sections = Record<Section, Claim[]>;

interface Context {
  readonly state: RunState;
  readonly records: readonly LedgerRecord[];
}

const VERDICT_WORDS: Readonly<Record<string, string>> = {
  confirmed: "Confirmed",
  suspicious: "Suspicious",
  "needs-review": "Needs review",
};
const STAGE_NAMES = { test: "tests", gate: "SonarQube", replay: "held-out replay" } as const;
const HASH_SHOWN = 12;

function lastRecord(records: readonly LedgerRecord[], match: (record: LedgerRecord) => boolean): LedgerRecord | undefined {
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index];
    if (record !== undefined && match(record)) return record;
  }
  return undefined;
}

function hashes(...records: (LedgerRecord | undefined)[]): string[] {
  return records.filter((record): record is LedgerRecord => record !== undefined).map((record) => record.hash);
}

function claim(text: string, refs: readonly string[], subject: string | null): Claim {
  return { text, refs, subject };
}

function titleOf(ctx: Context, findingId: string): string {
  return ctx.state.findings[findingId]?.title ?? "an unrecorded finding";
}

function verdictRecord(ctx: Context, id: string, message?: string): LedgerRecord | undefined {
  return lastRecord(
    ctx.records,
    (r) => r.investigationId === id && r.kind === "verdict" && (message === undefined || r.message === message),
  );
}

/** The last record of a check (`test`, `gate`, `replay` or `challenge`) for an investigation. */
function checkRecord(ctx: Context, id: string, stage: CheckName): LedgerRecord | undefined {
  return lastRecord(ctx.records, (r) => r.investigationId === id && r.message.startsWith(`${stage} `));
}

function lastOf(ctx: Context, id: string): LedgerRecord | undefined {
  return lastRecord(ctx.records, (r) => r.investigationId === id);
}

function investigations(ctx: Context): InvestigationState[] {
  return Object.values(ctx.state.investigations);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function reviewClaims(ctx: Context): Claim[] {
  return ctx.state.review.map((item) => {
    const verdict = VERDICT_WORDS[item.verdict] ?? "Not recorded";
    const text = `${verdict}: ${asSentence(item.title)} No repair was attempted; a person has to decide whether it is a defect.`;
    return claim(text, hashes(verdictRecord(ctx, item.findingId)), item.findingId);
  });
}

function mergeClaim(ctx: Context, inv: InvestigationState): Claim {
  const title = titleOf(ctx, inv.findingId);
  const text = `The branch repairing "${title}" is verified. A person reviews and merges it; nothing was merged.`;
  return claim(text, hashes(verdictRecord(ctx, inv.id, "repair verified")), inv.id);
}

function gateClaim(ctx: Context, inv: InvestigationState): Claim {
  const title = titleOf(ctx, inv.findingId);
  const text = `"${title}" passed tests and held-out replay, but SonarQube did not run. It is not verified; a person has to judge it.`;
  return claim(text, hashes(checkRecord(ctx, inv.id, "gate"), verdictRecord(ctx, inv.id)), inv.id);
}

function erroredClaim(ctx: Context, inv: InvestigationState): Claim {
  const title = titleOf(ctx, inv.findingId);
  const failure = lastRecord(ctx.records, (r) => r.investigationId === null && r.message.startsWith(`investigation ${inv.id} failed`));
  return claim(`The investigation of "${title}" failed ${plural(inv.failures, "time")} and was given up on.`, hashes(failure), inv.id);
}

function needsPerson(ctx: Context): Claim[] {
  const own = investigations(ctx).flatMap((inv) => {
    if (inv.repair === "verified") return [mergeClaim(ctx, inv)];
    if (inv.repair === "replay-passed-gate-unavailable") return [gateClaim(ctx, inv)];
    return inv.repair === "errored" ? [erroredClaim(ctx, inv)] : [];
  });
  return [...reviewClaims(ctx), ...own];
}

function verifiedClaim(ctx: Context, inv: InvestigationState): Claim {
  const title = titleOf(ctx, inv.findingId);
  const replay = currentResult(inv, "replay")?.summary ?? "not recorded";
  const critic = currentResult(inv, "challenge");
  const reviewed = critic?.status === "passed" ? ` A second agent tried to break it: ${critic.summary}.` : "";
  const text = `"${title}": tests passed, the SonarQube gate passed, and held-out replay says: ${replay}.${reviewed}`;
  const refs = hashes(
    verdictRecord(ctx, inv.id, "repair verified"),
    checkRecord(ctx, inv.id, "test"),
    checkRecord(ctx, inv.id, "gate"),
    checkRecord(ctx, inv.id, "replay"),
    ...(reviewed === "" ? [] : [checkRecord(ctx, inv.id, "challenge")]),
  );
  return claim(text, refs, inv.id);
}

function coveredClaim(ctx: Context, inv: InvestigationState): Claim {
  const other = inv.coveredBy === undefined ? "another finding" : `"${titleOf(ctx, ctx.state.investigations[inv.coveredBy]?.findingId ?? inv.coveredBy)}"`;
  const record = lastRecord(ctx.records, (r) => r.investigationId === inv.id && r.message.includes("already removes this finding"));
  return claim(`"${titleOf(ctx, inv.findingId)}": the repair of ${other} already removes it, so it was not repaired again.`, hashes(record), inv.id);
}

function attemptedClaim(ctx: Context, inv: InvestigationState): Claim {
  const title = titleOf(ctx, inv.findingId);
  const text = `"${title}": ${repairWords(inv.repair)}, after ${plural(inv.attempts.length, "attempt")}.`;
  return claim(text, hashes(verdictRecord(ctx, inv.id) ?? lastOf(ctx, inv.id)), inv.id);
}

function isOpen(inv: InvestigationState | undefined): boolean {
  return inv === undefined || !inv.finished || inv.repair === "not-reproduced" || inv.repair === "deferred";
}

function unresolvedClaims(ctx: Context): Claim[] {
  return Object.values(ctx.state.findings)
    .filter((finding) => finding.verdict === "confirmed" && isOpen(ctx.state.investigations[finding.id]))
    .map((finding) => {
      const inv = ctx.state.investigations[finding.id];
      const where = inv === undefined ? "not investigated yet" : repairWords(inv.repair);
      return claim(`"${finding.title}": confirmed, ${where}.`, hashes(verdictRecord(ctx, finding.id)), finding.id);
    });
}

function failedAttemptClaims(ctx: Context, inv: InvestigationState): Claim[] {
  const title = titleOf(ctx, inv.findingId);
  return inv.attempts
    .filter((attempt) => attempt.status === "failed")
    .map((attempt) => {
      const record = lastRecord(ctx.records, (r) => r.investigationId === inv.id && r.message.startsWith("repairer failed"));
      return claim(`Repair attempt ${attempt.n} for "${title}" failed: ${attempt.note}`, hashes(record), inv.id);
    });
}

const TROUBLE = /took over a stale lock|dropped a torn final line|investigation .+ failed:/;

function troubleClaims(ctx: Context): Claim[] {
  return ctx.records.filter((r) => r.kind === "system" && TROUBLE.test(r.message)).map((r) => claim(r.message, [r.hash], null));
}

function interruptionClaim(ctx: Context): Claim[] {
  const resumes = ctx.records.filter((r) => r.kind === "system" && r.message.startsWith("boot (resume)"));
  if (resumes.length === 0) return [];
  return [claim(`The run was interrupted and resumed ${plural(resumes.length, "time")}.`, resumes.map((r) => r.hash), null)];
}

const FAILED_CHECK = /^(test|gate|replay) failed for ([0-9a-f]+)$/;

/** A repair a check turned down: the attempt still counts as committed, so only the ledger shows it. */
function failedCheckClaims(ctx: Context): Claim[] {
  return ctx.records.flatMap((r) => {
    const match = r.kind === "fact" && r.investigationId !== null ? FAILED_CHECK.exec(r.message) : null;
    if (match === null || r.investigationId === null) return [];
    const stage = match[1] as keyof typeof STAGE_NAMES;
    const inv = ctx.state.investigations[r.investigationId];
    const title = inv === undefined ? r.investigationId : titleOf(ctx, inv.findingId);
    return [claim(`The repair of "${title}" at ${match[2]} failed its ${STAGE_NAMES[stage]}.`, [r.hash], r.investigationId)];
  });
}

function wentWrongClaims(ctx: Context): Claim[] {
  const attempts = investigations(ctx).flatMap((inv) => failedAttemptClaims(ctx, inv));
  return [...attempts, ...failedCheckClaims(ctx), ...troubleClaims(ctx), ...interruptionClaim(ctx)];
}

function neverRanFor(ctx: Context, inv: InvestigationState): Claim[] {
  const title = titleOf(ctx, inv.findingId);
  if (inv.head === null) {
    const text = `"${title}": no repair existed, so tests, SonarQube and held-out replay never ran (${repairWords(inv.repair)}).`;
    return inv.finished ? [claim(text, hashes(verdictRecord(ctx, inv.id) ?? lastOf(ctx, inv.id)), inv.id)] : [];
  }
  const stages = ["test", "gate", "replay"] as const;
  const critic = currentResult(inv, "challenge");
  const unreviewed = critic?.status === "unavailable" ? [claim(`No critic reviewed the repair of "${title}": ${critic.summary}.`, hashes(checkRecord(ctx, inv.id, "challenge")), inv.id)] : [];
  const missing = stages.flatMap((stage) => {
    const result = currentResult(inv, stage);
    if (result?.status === "unavailable") {
      return [claim(`SonarQube did not run for "${title}": ${result.summary}`, hashes(checkRecord(ctx, inv.id, stage)), inv.id)];
    }
    if (result !== undefined) return [];
    return [claim(`${STAGE_NAMES[stage]} never ran for "${title}".`, hashes(lastOf(ctx, inv.id)), inv.id)];
  });
  return [...missing, ...unreviewed];
}

function unexercised(ctx: Context): Claim[] {
  return ctx.records
    .filter((r) => r.kind === "system" && r.message.startsWith("invariants never exercised"))
    .map((r) => claim(r.message, [r.hash], null));
}

function neverRanClaims(ctx: Context): Claim[] {
  return [...investigations(ctx).flatMap((inv) => neverRanFor(ctx, inv)), ...unexercised(ctx)];
}

/** No claim without a ledger hash: one that has none is not made, and the gap is reported instead. */
function demoteUnsupported(sections: Sections): Sections {
  const unsupported: Claim[] = [];
  const kept = (claims: Claim[]): Claim[] =>
    claims.filter((item) => {
      if (item.refs.length > 0) return true;
      unsupported.push(claim(`Not claimed, because no ledger record supports it: ${item.text}`, [], item.subject));
      return false;
    });
  const result: Sections = {
    needsPerson: kept(sections.needsPerson),
    verified: kept(sections.verified),
    together: kept(sections.together),
    attempted: kept(sections.attempted),
    unresolved: kept(sections.unresolved),
    wentWrong: kept(sections.wentWrong),
    neverRan: kept(sections.neverRan),
  };
  result.wentWrong.push(...unsupported);
  return result;
}

function humourFor(sections: Sections): string {
  if (sections.neverRan.some((item) => item.text.startsWith("SonarQube did not run"))) {
    return "A quality gate that does not run passes nothing, and has been recorded as exactly that.";
  }
  if (sections.needsPerson.length === 0) return "Nothing needs a person, which is a sentence worth reading twice.";
  return "Every branch is still unmerged, as designed; the last click remains yours.";
}

function repairOf(ctx: Context, item: Claim): RepairStatus | undefined {
  return item.subject === null ? undefined : ctx.state.investigations[item.subject]?.repair;
}

function countRepair(ctx: Context, items: readonly Claim[], repair: RepairStatus): Claim[] {
  return items.filter((item) => repairOf(ctx, item) === repair);
}

function foundLine(ctx: Context, sections: Sections): string {
  const confirmed = Object.values(ctx.state.findings).filter((finding) => finding.verdict === "confirmed").length;
  const covered = countRepair(ctx, sections.attempted, "covered").length;
  const along = covered === 0 ? "" : `, and ${covered} more fixed by another bug's repair`;
  return `Found ${plural(confirmed, "confirmed bug")}: ${sections.verified.length} repaired and verified${along}.`;
}

function criticPassedAll(ctx: Context, items: readonly Claim[]): boolean {
  return items.every((item) => {
    const inv = item.subject === null ? undefined : ctx.state.investigations[item.subject];
    return inv !== undefined && currentResult(inv, "challenge")?.status === "passed";
  });
}

function gateDownLine(ctx: Context, sections: Sections): string[] {
  const waiting = countRepair(ctx, sections.needsPerson, "replay-passed-gate-unavailable");
  if (waiting.length === 0) return [];
  const critic = criticPassedAll(ctx, waiting) ? ", and the critic could not break them" : "";
  return [`${waiting.length} repaired but not verified: tests and held-out replay passed${critic}, but SonarQube never reported on them, so they are not called verified.`];
}

function needsYouLine(ctx: Context, sections: Sections): string {
  const branches = countRepair(ctx, sections.needsPerson, "verified").length + countRepair(ctx, sections.needsPerson, "replay-passed-gate-unavailable").length;
  const odd = sections.needsPerson.filter((item) => repairOf(ctx, item) === undefined).length;
  const noun = branches === 1 ? "branch" : "branches";
  const review = branches === 0 ? "no repair branch to review" : `${branches} repair ${noun} to review (nothing was merged)`;
  return odd === 0 ? `Needs you: ${review}.` : `Needs you: ${review}, and ${plural(odd, "odd result")} to judge.`;
}

function wentWrongLine(ctx: Context, sections: Sections): string {
  if (sections.wentWrong.length === 0) return "Went wrong: nothing recorded.";
  const resumes = ctx.records.filter((r) => r.kind === "system" && r.message.startsWith("boot (resume)")).length;
  const restart = resumes === 0 ? "" : `, including ${plural(resumes, "stop")} that the run picked up again from its checkpoint`;
  return `Went wrong: ${plural(sections.wentWrong.length, "problem")}, listed below${restart}.`;
}

function neverRanLine(sections: Sections): string[] {
  const count = sections.neverRan.length;
  return count === 0 ? [] : [`Never checked: ${plural(count, "check")} did not run, and each one is listed below.`];
}

function morningLines(ctx: Context, sections: Sections): string[] {
  return [foundLine(ctx, sections), ...gateDownLine(ctx, sections), needsYouLine(ctx, sections), wentWrongLine(ctx, sections), ...neverRanLine(sections)];
}

function buildSections(ctx: Context): Sections {
  const all = investigations(ctx);
  return demoteUnsupported({
    needsPerson: needsPerson(ctx),
    verified: all.filter((inv) => inv.repair === "verified").map((inv) => verifiedClaim(ctx, inv)),
    together: combinedClaims(ctx.state, ctx.records),
    attempted: [
      ...all.filter((inv) => inv.attempts.length > 0 && inv.repair !== "verified").map((inv) => attemptedClaim(ctx, inv)),
      ...all.filter((inv) => inv.repair === "covered").map((inv) => coveredClaim(ctx, inv)),
    ],
    unresolved: unresolvedClaims(ctx),
    wentWrong: wentWrongClaims(ctx),
    neverRan: neverRanClaims(ctx),
  });
}

const EMPTY: Sections = { needsPerson: [], verified: [], together: [], attempted: [], unresolved: [], wentWrong: [], neverRan: [] };

/** Builds the morning report from a run directory's contents. */
export function buildReport(run: RunSnapshot): Report {
  const { state, verification } = run;
  const ctx = state === null ? null : { state, records: run.records };
  const sections = ctx === null ? EMPTY : buildSections(ctx);
  return {
    runId: state?.runId ?? null,
    target: state?.target ?? null,
    started: state?.started ?? null,
    closed: state?.closed ?? null,
    records: run.records.length,
    chain: verification === null ? null : { ok: verification.ok, problems: verification.problems },
    ...sections,
    tools: toolUse(run),
    humour: humourFor(sections),
    morning: ctx === null ? [] : morningLines(ctx, sections),
  };
}

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

/** Text from a run, made safe to put in Markdown that may be rendered as HTML. One line, no markup. */
export function escapeMarkdown(text: string): string {
  return text
    .replaceAll(/\s+/g, " ")
    .replaceAll(/[&<>]/g, (char) => ENTITIES[char] ?? char)
    .replaceAll(/[\\`*_[\]|~]/g, (char) => `\\${char}`)
    .trim();
}

function line(item: Claim): string {
  const refs = item.refs.map((hash) => `\`${hash.slice(0, HASH_SHOWN)}\``).join(" ");
  return `- ${escapeMarkdown(item.text)}${refs === "" ? "" : ` ${refs}`}`;
}

function section(title: string, items: readonly Claim[], none: string): string[] {
  return [`## ${title} (${items.length})`, "", ...(items.length === 0 ? [none] : items.map(line)), ""];
}

function chainLine(report: Report): string {
  if (report.chain === null) return "Ledger: not recorded, so nothing below can be checked against a hash.";
  if (report.chain.ok) return `Ledger: ${plural(report.records, "record")}, hash chain intact.`;
  const problems = report.chain.problems.map(escapeMarkdown).join("; ");
  return `**LEDGER CHAIN BROKEN.** Do not trust this report. ${problems}`;
}

function headerLines(report: Report): string[] {
  const shown = (value: string | null, fallback: string): string => (value === null || value === "" ? fallback : escapeMarkdown(value));
  return [
    `# AFTERIMAGE report: ${shown(report.runId, "no run recorded")}`,
    "",
    `Target: ${shown(report.target, "not recorded")}. Started: ${shown(report.started, "not recorded")}. Closed: ${shown(report.closed, "not closed")}.`,
    "",
    chainLine(report),
    "",
  ];
}

/** The report as Markdown. */
export function renderReport(report: Report): string {
  const lines = [
    ...headerLines(report),
    "## Good morning",
    "",
    ...(report.morning.length === 0 ? ["No run state was recorded."] : report.morning.map((text) => `- ${escapeMarkdown(text)}`)),
    "",
    ...section("Needs a person", report.needsPerson, "Nothing recorded needs a person."),
    ...section("Verified", report.verified, "Nothing was verified."),
    ...section("All repairs together", report.together, "The repairs were not tried together in this run."),
    ...section("Attempted, not verified", report.attempted, "No repair was attempted and left unverified."),
    ...section("Unresolved", report.unresolved, "No confirmed finding is waiting."),
    ...section("What went wrong", report.wentWrong, "Nothing recorded went wrong."),
    ...section("Checks that never ran", report.neverRan, "No check is recorded as skipped."),
    ...renderToolUse(report.tools),
    "---",
    "",
    escapeMarkdown(report.humour),
    "",
  ];
  return lines.join("\n");
}

/** Writes `report.md` into the run directory and returns its path. */
export function writeReport(runDir: string): string {
  const file = path.join(path.resolve(runDir), "report.md");
  writeFileAtomic(file, renderReport(buildReport(readRun(runDir))));
  return file;
}

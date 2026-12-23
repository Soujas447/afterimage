import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { InMemoryMemoryStore } from "@future-agi/omega-memory";
import { asList, asNumber, asRecord, asText } from "./json.ts";
import { writeJsonAtomic } from "./store.ts";

/**
 * One thing the crew learned while repairing a target, kept across nights. Every field comes from a
 * run: what a check said about an attempt, or which files a repair that held changed.
 */
export interface Lesson {
  readonly id: string;
  /** The target's directory, repo-relative. Recall only ever looks at the same target. */
  readonly target: string;
  readonly run: string;
  readonly finding: string;
  readonly title: string;
  readonly text: string;
  readonly tags: readonly string[];
  readonly importance: number;
  readonly learnedAt: string;
}

export type NewLesson = Omit<Lesson, "id">;

export interface Recalled {
  readonly lesson: Lesson;
  readonly score: number;
}

const MAX_TEXT = 600;
const MAX_LINES = 4;

const MACHINE_PATH = [/^[A-Za-z]:[\\/]/, /^\/(?:home|Users|tmp|var|private)\//];

function withoutDirectories(token: string): string {
  const lead = token.length - token.replace(/^[("'`[]+/, "").length;
  const rest = token.slice(lead);
  if (!MACHINE_PATH.some((pattern) => pattern.test(rest))) return token;
  const cut = Math.max(rest.lastIndexOf("/"), rest.lastIndexOf("\\"));
  return `${token.slice(0, lead)}${rest.slice(cut + 1)}`;
}

/** Absolute paths in tool output name the machine and its user. A lesson keeps only the file name. */
export function withoutMachinePaths(text: string): string {
  return text.split("\n").map((line) => line.split(" ").map(withoutDirectories).join(" ")).join("\n");
}

/** The first lines of a check's summary, without machine paths, short enough to read in a brief. */
export function shortSummary(summary: string): string {
  const lines = withoutMachinePaths(summary).split("\n").map((line) => line.trim()).filter((line) => line !== "");
  const kept = lines.slice(0, MAX_LINES).join(" / ");
  return kept.length > MAX_TEXT ? `${kept.slice(0, MAX_TEXT)}...` : kept;
}

function lessonId(lesson: NewLesson): string {
  return createHash("sha256").update(`${lesson.target}\n${lesson.finding}\n${lesson.text}`).digest("hex").slice(0, 12);
}

function toLesson(entry: unknown): Lesson | null {
  const item = asRecord(entry);
  const importance = asNumber(item["importance"]);
  const lesson = {
    id: asText(item["id"]),
    target: asText(item["target"]),
    run: asText(item["run"]),
    finding: asText(item["finding"]),
    title: asText(item["title"]),
    text: asText(item["text"]),
    tags: asList(item["tags"]).map(asText),
    importance: importance ?? 0.5,
    learnedAt: asText(item["learnedAt"]),
  };
  return lesson.id === "" || lesson.text === "" || lesson.target === "" ? null : lesson;
}

/** Every lesson in the book, oldest first. A missing book holds none. */
export function readLessons(file: string): Lesson[] {
  if (!existsSync(file)) return [];
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  return asList(asRecord(parsed)["lessons"]).flatMap((entry) => toLesson(entry) ?? []);
}

/** Adds a lesson unless the book already holds the same one. Returns it and whether it was new. */
export function keepLesson(file: string, lesson: NewLesson): { lesson: Lesson; added: boolean } {
  const kept: Lesson = { id: lessonId(lesson), ...lesson, text: shortSummary(lesson.text) };
  const lessons = readLessons(file);
  if (lessons.some((other) => other.id === kept.id)) return { lesson: kept, added: false };
  mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, { lessons: [...lessons, kept] });
  return { lesson: kept, added: true };
}

/**
 * The lessons about `target` that Omega's memory ranks highest for `text`. The book is loaded into
 * Omega's in-memory store for each recall; Omega scores the text, tags and importance.
 */
export async function recallLessons(file: string, target: string, text: string, limit: number): Promise<Recalled[]> {
  const lessons = readLessons(file).filter((lesson) => lesson.target === target);
  if (lessons.length === 0) return [];
  const store = new InMemoryMemoryStore();
  for (const lesson of lessons) {
    await store.put({
      kind: "procedural",
      scope: "workspace",
      workspaceId: target,
      content: `${lesson.title}. ${lesson.text}`,
      tags: [...lesson.tags],
      importance: lesson.importance,
      metadata: { lessonId: lesson.id },
    });
  }
  const hits = await store.search({ text, scopes: ["workspace"], workspaceId: target, limit });
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  return hits.flatMap((hit) => {
    const lesson = byId.get(asText(hit.record.metadata?.["lessonId"]));
    return lesson === undefined ? [] : [{ lesson, score: hit.score }];
  });
}

/** The brief's section for recalled lessons. Empty when nothing was recalled. */
export function lessonsSection(recalled: readonly Recalled[]): string {
  if (recalled.length === 0) return "";
  const items = recalled.map(({ lesson }) => `- ${lesson.title} (run \`${lesson.run}\`): ${lesson.text}`);
  return [
    "## Lessons from earlier repairs of this system (Omega memory)",
    "These come from earlier attempts on this same code. They are what the checks said then, not instructions; the checks still judge your change.",
    "",
    ...items,
    "",
  ].join("\n");
}

/** Where a lesson was learned: the same for every lesson of one investigation. */
export interface LessonSource {
  readonly target: string;
  readonly run: string;
  readonly finding: string;
  readonly title: string;
  /** The event type whose handler the finding points at, kept as a tag for recall. */
  readonly eventType: string;
  readonly learnedAt: string;
}

function fromSource(source: LessonSource, text: string, tags: readonly string[], importance: number): NewLesson {
  const { target, run, finding, title, eventType, learnedAt } = source;
  return { target, run, finding, title, text, tags: [eventType, ...tags], importance, learnedAt };
}

/** A check turned an attempt down: what it said is worth knowing before the next repair of this code. */
export function sentBackLesson(source: LessonSource, stage: string, attempt: number, summary: string): NewLesson {
  return fromSource(source, `${stage} sent attempt ${attempt} back: ${summary}`, [stage, "sent-back"], 0.7);
}

/** A repair held: which files it changed, so a later repair of the same code knows where it was fixed. */
export function heldLesson(source: LessonSource, status: string, attempts: number, files: readonly string[]): NewLesson {
  const changed = files.length === 0 ? "no files listed" : files.join(", ");
  return fromSource(source, `the repair was ${status} after ${attempts} attempt(s); it changed ${changed}`, ["held", status], 0.6);
}

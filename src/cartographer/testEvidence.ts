import ts from "typescript";
import { compareText } from "../compare.ts";
import { collectMany, refOf } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import type { Observation } from "./terminal.ts";

const TITLE_RULE = /stays|remains|cannot|never/i;
const TEST_FUNCTIONS = new Set(["test", "it"]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(title: string, state: string): boolean {
  return new RegExp(`\\b${escapeRegExp(state)}\\b`, "i").test(title);
}

/** States named in the title; failing that, states appearing as string literals in the body. */
function mentionedStates(call: ts.CallExpression, title: string, candidates: readonly string[]): string[] {
  const inTitle = candidates.filter((state) => mentions(title, state));
  if (inTitle.length > 0) return inTitle;
  const literals = new Set(
    collectMany([call], (n) => (ts.isStringLiteralLike(n) ? [n.text] : [])),
  );
  return candidates.filter((state) => literals.has(state));
}

function testObservations(n: ts.Node, unit: SourceUnit, candidates: readonly string[]): Observation[] {
  if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return [];
  if (!TEST_FUNCTIONS.has(n.expression.text)) return [];
  const title = n.arguments[0];
  if (!title || !ts.isStringLiteralLike(title) || !TITLE_RULE.test(title.text)) return [];
  const ref = refOf(unit, n);
  return mentionedStates(n, title.text, candidates).map((state) => ({
    kind: null,
    state,
    evidence: { kind: "test", detail: `test "${title.text}" expects "${state}" to hold`, ref },
  }));
}

/** Tests titled like "stays", "remains", "cannot" or "never" that mention a candidate state. */
export function findTestObservations(
  testUnits: readonly SourceUnit[],
  candidateStates: ReadonlySet<string>,
): Observation[] {
  const candidates = [...candidateStates].sort(compareText);
  return testUnits.flatMap((unit) =>
    collectMany([unit.sf], (n) => testObservations(n, unit, candidates)),
  );
}

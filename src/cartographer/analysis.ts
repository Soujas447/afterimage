import ts from "typescript";
import { effectOf } from "./effects.ts";
import type { TypeIndex } from "./effects.ts";
import { entityKindOf, kindOfRepositoryCall } from "./kinds.ts";
import { compareText } from "../compare.ts";
import {
  calleeName,
  collectMany,
  compareRefs,
  contains,
  refOf,
  unique,
} from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import type { HandlerInfo } from "../model/types.ts";

export type HandlerFacts = Pick<HandlerInfo, "emits" | "writes" | "guards" | "effects" | "dedupes">;
type Write = HandlerInfo["writes"][number];

const EMIT_METHODS = new Set(["publish", "emit", "dispatch"]);
const SAVE_METHODS = new Set(["save", "create", "insert"]);
const STATE_PROPERTIES = new Set(["status", "state"]);
const TERMINAL_WORDS = /terminal|final/i;
const DEDUPE_RECEIVER = /seen|processed|dedup|handled|idempot/i;
const ID_REFERENCE = /\bid\b|Id\b/;
const EVENT_ID_REFERENCE = /\b(event|evt|e|msg|message)\.id\b|\beventId\b/;
const MEMBERSHIP_METHODS = new Set(["has", "includes", "contains"]);

function findEmits(roots: readonly ts.Node[]): string[] {
  const types = collectMany(roots, (n) => {
    if (!ts.isCallExpression(n) || !EMIT_METHODS.has(calleeName(n))) return [];
    const first = n.arguments[0];
    return first && ts.isStringLiteralLike(first) ? [first.text] : [];
  });
  return unique(types);
}

function isStateAccess(n: ts.Node): n is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(n) && STATE_PROPERTIES.has(n.name.text);
}

function assignmentWrite(n: ts.Node, unit: SourceUnit): Write[] {
  if (!ts.isBinaryExpression(n) || n.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return [];
  if (!isStateAccess(n.left) || !ts.isStringLiteralLike(n.right)) return [];
  const entityKind = entityKindOf(n.left.expression, unit);
  return [{ entityKind, state: n.right.text, ref: refOf(unit, n) }];
}

function stateLiterals(obj: ts.ObjectLiteralExpression): string[] {
  return obj.properties.flatMap((prop) => {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) return [];
    if (!STATE_PROPERTIES.has(prop.name.text)) return [];
    return ts.isStringLiteralLike(prop.initializer) ? [prop.initializer.text] : [];
  });
}

function spreadKind(obj: ts.ObjectLiteralExpression, unit: SourceUnit): string | null {
  for (const prop of obj.properties) {
    if (!ts.isSpreadAssignment(prop)) continue;
    const kind = entityKindOf(prop.expression, unit);
    if (kind !== null) return kind;
  }
  return null;
}

function savedWrites(n: ts.Node, unit: SourceUnit): Write[] {
  if (!ts.isCallExpression(n) || !SAVE_METHODS.has(calleeName(n))) return [];
  const objects = n.arguments.filter(ts.isObjectLiteralExpression);
  return objects.flatMap((obj) => {
    const entityKind = kindOfRepositoryCall(n) ?? spreadKind(obj, unit);
    return stateLiterals(obj).map((state) => ({ entityKind, state, ref: refOf(unit, obj) }));
  });
}

function mentionsState(condition: ts.Expression): boolean {
  return contains(condition, (n) => {
    if (isStateAccess(n)) return true;
    const name = ts.isIdentifier(n) || ts.isPropertyAccessExpression(n) ? n.getText() : "";
    return TERMINAL_WORDS.test(name);
  });
}

function guardOf(n: ts.Node, unit: SourceUnit): HandlerFacts["guards"] {
  if (!ts.isIfStatement(n) || !mentionsState(n.expression)) return [];
  const expression = n.expression.getText(unit.sf).replace(/\s+/g, " ");
  return [{ expression, ref: refOf(unit, n) }];
}

function receiverText(callee: ts.PropertyAccessExpression): string {
  return callee.expression.getText();
}

function isMembershipDedupe(n: ts.Node): boolean {
  if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return false;
  const argument = n.arguments[0];
  if (!MEMBERSHIP_METHODS.has(n.expression.name.text) || !argument) return false;
  return isIdLookup(receiverText(n.expression), argument.getText());
}

function isIndexedDedupe(n: ts.Node): boolean {
  if (!ts.isElementAccessExpression(n)) return false;
  return isIdLookup(n.expression.getText(), n.argumentExpression.getText());
}

function isIdLookup(receiver: string, argument: string): boolean {
  if (!ID_REFERENCE.test(argument)) return false;
  return DEDUPE_RECEIVER.test(receiver) || EVENT_ID_REFERENCE.test(argument);
}

function sortedByRef<T extends { readonly ref: HandlerInfo["ref"] }>(
  items: readonly T[],
  tieBreak: (item: T) => string,
): T[] {
  return [...items].sort(
    (a, b) => compareRefs(a.ref, b.ref) || compareText(tieBreak(a), tieBreak(b)),
  );
}

/** Reads emits, state writes, guards, effects and dedupe checks from the given code. */
export function analyzeRoots(
  roots: readonly ts.Node[],
  unit: SourceUnit,
  types: TypeIndex,
): HandlerFacts {
  const writes = collectMany(roots, (n) => [...assignmentWrite(n, unit), ...savedWrites(n, unit)]);
  const guards = collectMany(roots, (n) => guardOf(n, unit));
  const effects = collectMany(roots, (n) => {
    const effect = effectOf(n, unit, types);
    return effect ? [{ kind: effect.kind, ref: effect.ref }] : [];
  });
  return {
    emits: findEmits(roots),
    writes: sortedByRef(writes, (w) => w.state),
    guards: sortedByRef(guards, (g) => g.expression),
    effects: sortedByRef(effects, (e) => e.kind),
    dedupes: roots.some((root) => contains(root, (n) => isMembershipDedupe(n) || isIndexedDedupe(n))),
  };
}

import ts from "typescript";
import { analyzeRoots } from "./analysis.ts";
import type { TypeIndex } from "./effects.ts";
import { compareText } from "../compare.ts";
import { collectMany, refOf, unwrap } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import type { HandlerInfo, SourceRef } from "../model/types.ts";

const REGISTER_METHODS = new Set(["on", "subscribe", "handle"]);

/** The name of a same-file function a call refers to: `fn()` or `this.fn()`. */
function localCalleeName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  const onThis =
    ts.isPropertyAccessExpression(callee) && callee.expression.kind === ts.SyntaxKind.ThisKeyword;
  return onThis ? callee.name.text : undefined;
}

function calledBodies(n: ts.Node, unit: SourceUnit): ts.Node[] {
  if (!ts.isCallExpression(n)) return [];
  const name = localCalleeName(n);
  const body = name === undefined ? undefined : unit.functions.get(name)?.body;
  return body ? [body] : [];
}

function isInside(inner: ts.Node, outer: ts.Node): boolean {
  return outer.pos <= inner.pos && inner.end <= outer.end;
}

/** The handler's own code plus the bodies of same-file functions it calls, one level deep. */
function followCalls(roots: readonly ts.Node[], unit: SourceUnit): ts.Node[] {
  const extra = collectMany(roots, (n) => calledBodies(n, unit));
  const fresh = extra.filter(
    (body, i) =>
      extra.indexOf(body) === i && !roots.some((root) => isInside(body, root)),
  );
  return [...roots, ...fresh];
}

function buildHandler(
  eventType: string,
  ref: SourceRef,
  roots: readonly ts.Node[],
  unit: SourceUnit,
  types: TypeIndex,
): HandlerInfo {
  return { eventType, ref, ...analyzeRoots(followCalls(roots, unit), unit, types) };
}

function handlerBody(arg: ts.Expression, unit: SourceUnit): ts.Node | undefined {
  if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) return arg.body;
  return ts.isIdentifier(arg) ? unit.functions.get(arg.text)?.body : undefined;
}

function registration(n: ts.Node, unit: SourceUnit, types: TypeIndex): HandlerInfo[] {
  if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return [];
  if (!REGISTER_METHODS.has(n.expression.name.text)) return [];
  const [type, handler] = n.arguments;
  if (!type || !handler || !ts.isStringLiteralLike(type)) return [];
  const body = handlerBody(handler, unit);
  return body ? [buildHandler(type.text, refOf(unit, n), [body], unit, types)] : [];
}

function isEventTypeAccess(expr: ts.Expression): boolean {
  const inner = unwrap(expr);
  return ts.isPropertyAccessExpression(inner) && inner.name.text === "type";
}

/** Case clauses that fall through to a shared body each become a handler. */
function clauseHandlers(sw: ts.SwitchStatement, unit: SourceUnit, types: TypeIndex): HandlerInfo[] {
  const handlers: HandlerInfo[] = [];
  let pending: { type: string; clause: ts.CaseClause }[] = [];
  for (const clause of sw.caseBlock.clauses) {
    if (ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)) {
      pending.push({ type: clause.expression.text, clause });
    }
    if (clause.statements.length === 0) continue;
    for (const label of pending) {
      const ref = refOf(unit, label.clause);
      handlers.push(buildHandler(label.type, ref, clause.statements, unit, types));
    }
    pending = [];
  }
  return handlers;
}

function switchHandlers(n: ts.Node, unit: SourceUnit, types: TypeIndex): HandlerInfo[] {
  if (!ts.isSwitchStatement(n) || !isEventTypeAccess(n.expression)) return [];
  return clauseHandlers(n, unit, types);
}

/** Handlers registered with on/subscribe/handle, and `case` clauses of `switch (x.type)`. */
export function findHandlers(unit: SourceUnit, types: TypeIndex): HandlerInfo[] {
  return collectMany([unit.sf], (n) => [
    ...registration(n, unit, types),
    ...switchHandlers(n, unit, types),
  ]);
}

export function compareHandlers(a: HandlerInfo, b: HandlerInfo): number {
  return (
    compareText(a.eventType, b.eventType) ||
    compareText(a.ref.file, b.ref.file) ||
    a.ref.line - b.ref.line
  );
}

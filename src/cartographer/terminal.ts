import ts from "typescript";
import { entityKindOf, kindFromName } from "./kinds.ts";
import { collectMany, refOf, unique, unwrap } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import type { Evidence } from "../model/types.ts";

/** One piece of evidence that an entity kind has a terminal state. The kind may be unknown. */
export interface Observation {
  readonly kind: string | null;
  readonly state: string;
  readonly evidence: Evidence;
}

interface TerminalDeclaration {
  readonly name: string;
  readonly states: readonly string[];
  readonly observations: readonly Observation[];
}

interface Match {
  readonly state: string;
  readonly subject: ts.Expression;
}

interface GuardContext {
  readonly declared: ReadonlyMap<string, readonly string[]>;
  readonly known: ReadonlySet<string>;
}

const TERMINAL_NAME = /terminal|final/i;
const STATE_PROPERTIES = new Set(["status", "state"]);
const FILLER_WORDS = new Set(["terminal", "final", "state", "states", "status", "statuses"]);
/** States that read as an end of life even when no constant says so. */
const TERMINAL_LEXICON = new Set([
  "cancelled", "canceled", "completed", "closed", "delivered", "failed", "rejected", "done",
  "settled", "expired", "void", "voided", "fulfilled", "finished", "resolved", "archived",
  "terminated", "refunded",
]);

/** `TERMINAL_ORDER_STATES` gives `order`; `TERMINAL_STATES` gives null. */
function kindFromConstantName(name: string): string | null {
  const words = name
    .split(/_|(?<=[a-z0-9])(?=[A-Z])/)
    .map((word) => word.toLowerCase())
    .filter((word) => word !== "" && !FILLER_WORDS.has(word));
  const [first, ...rest] = words;
  if (first === undefined) return null;
  const camel = first + rest.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return kindFromName(camel);
}

function statementOf(decl: ts.VariableDeclaration): ts.Node {
  const list = decl.parent;
  return ts.isVariableDeclarationList(list) && ts.isVariableStatement(list.parent)
    ? list.parent
    : decl;
}

function declarationOf(n: ts.Node, unit: SourceUnit): TerminalDeclaration[] {
  if (!ts.isVariableDeclaration(n) || !ts.isIdentifier(n.name) || !n.initializer) return [];
  if (!TERMINAL_NAME.test(n.name.text)) return [];
  const states = unique(
    collectMany([n.initializer], (lit) => (ts.isStringLiteralLike(lit) ? [lit.text] : [])),
  );
  const kind = kindFromConstantName(n.name.text);
  const ref = refOf(unit, statementOf(n));
  const observations = states.map((state): Observation => {
    const detail = `${n.name.getText()} declares "${state}" as a terminal state`;
    return { kind, state, evidence: { kind: "declaration", detail, ref } };
  });
  return states.length === 0 ? [] : [{ name: n.name.text, states, observations }];
}

function findDeclarations(units: readonly SourceUnit[]): TerminalDeclaration[] {
  return units.flatMap((unit) => collectMany([unit.sf], (n) => declarationOf(n, unit)));
}

function isStateAccess(n: ts.Node): n is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(n) && STATE_PROPERTIES.has(n.name.text);
}

function isTerminalLike(state: string, ctx: GuardContext): boolean {
  return ctx.known.has(state) || TERMINAL_LEXICON.has(state.toLowerCase());
}

function comparisonMatches(e: ts.BinaryExpression): Match[] {
  const { left, right } = e;
  if (isStateAccess(left) && ts.isStringLiteralLike(right)) {
    return [{ state: right.text, subject: left.expression }];
  }
  if (isStateAccess(right) && ts.isStringLiteralLike(left)) {
    return [{ state: left.text, subject: right.expression }];
  }
  return [];
}

function binaryMatches(e: ts.BinaryExpression, ctx: GuardContext): Match[] {
  const op = e.operatorToken.kind;
  if (op === ts.SyntaxKind.BarBarToken) {
    return [...terminalMatches(e.left, ctx), ...terminalMatches(e.right, ctx)];
  }
  const isEquality = op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken;
  return isEquality ? comparisonMatches(e).filter((m) => isTerminalLike(m.state, ctx)) : [];
}

function listedStates(receiver: ts.Expression, ctx: GuardContext): string[] {
  const list = unwrap(receiver);
  if (ts.isIdentifier(list)) return [...(ctx.declared.get(list.text) ?? [])];
  if (!ts.isArrayLiteralExpression(list)) return [];
  const literals = list.elements.flatMap((el) => (ts.isStringLiteralLike(el) ? [el.text] : []));
  return literals.filter((state) => isTerminalLike(state, ctx));
}

/** `TERMINAL.has(order.status)` or `["a", "b"].includes(order.status)`. */
function membershipMatches(call: ts.CallExpression, ctx: GuardContext): Match[] {
  const callee = call.expression;
  const argument = call.arguments[0];
  if (!ts.isPropertyAccessExpression(callee) || !argument) return [];
  if (callee.name.text !== "has" && callee.name.text !== "includes") return [];
  const subject = unwrap(argument);
  if (!isStateAccess(subject)) return [];
  return listedStates(callee.expression, ctx).map((state) => ({
    state,
    subject: subject.expression,
  }));
}

/** States the condition is true for, reading only positive tests joined by `||`. */
function terminalMatches(condition: ts.Expression, ctx: GuardContext): Match[] {
  const e = unwrap(condition);
  if (ts.isBinaryExpression(e)) return binaryMatches(e, ctx);
  return ts.isCallExpression(e) ? membershipMatches(e, ctx) : [];
}

function returnsEarly(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement)) return true;
  return ts.isBlock(statement) && statement.statements.some(ts.isReturnStatement);
}

function guardObservations(n: ts.Node, unit: SourceUnit, ctx: GuardContext): Observation[] {
  if (!ts.isIfStatement(n) || !returnsEarly(n.thenStatement)) return [];
  const ref = refOf(unit, n);
  return terminalMatches(n.expression, ctx).map(({ state, subject }) => {
    const detail = `returns early when ${subject.getText(unit.sf)} is "${state}"`;
    return { kind: entityKindOf(subject, unit), state, evidence: { kind: "guard", detail, ref } };
  });
}

function guardContext(declarations: readonly TerminalDeclaration[]): GuardContext {
  const declared = new Map<string, readonly string[]>();
  for (const decl of declarations) {
    if (!declared.has(decl.name)) declared.set(decl.name, decl.states);
  }
  return { declared, known: new Set(declarations.flatMap((decl) => decl.states)) };
}

/** Terminal-state evidence from declared constants and early-return guards. */
export function findSourceObservations(units: readonly SourceUnit[]): Observation[] {
  const declarations = findDeclarations(units);
  const ctx = guardContext(declarations);
  const guards = units.flatMap((unit) =>
    collectMany([unit.sf], (n) => guardObservations(n, unit, ctx)),
  );
  return [...declarations.flatMap((decl) => decl.observations), ...guards];
}

/** States that read as terminal even without a constant, used to match test titles. */
export function isLexiconTerminal(state: string): boolean {
  return TERMINAL_LEXICON.has(state.toLowerCase());
}

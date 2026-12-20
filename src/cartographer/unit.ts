import ts from "typescript";
import type { SourceRef } from "../model/types.ts";

const MAX_EXCERPT_LINES = 12;

export type FunctionNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

/** One parsed source file plus the small indexes the analysis needs. */
export interface SourceUnit {
  /** Repo-relative, forward slashes. */
  readonly file: string;
  readonly sf: ts.SourceFile;
  readonly isTest: boolean;
  readonly lines: readonly string[];
  readonly functions: ReadonlyMap<string, FunctionNode>;
  readonly variables: ReadonlyMap<string, readonly ts.VariableDeclaration[]>;
}

/** Visits a node and every descendant, parents first. */
export function walk(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => {
    walk(child, visit);
  });
}

/** Gathers what `pick` returns for every node under the roots. */
export function collectMany<T>(
  roots: readonly ts.Node[],
  pick: (n: ts.Node) => readonly T[],
): T[] {
  const out: T[] = [];
  for (const root of roots) {
    walk(root, (n) => {
      out.push(...pick(n));
    });
  }
  return out;
}

/** True when the node or any descendant satisfies the predicate. */
export function contains(node: ts.Node, predicate: (n: ts.Node) => boolean): boolean {
  if (predicate(node)) return true;
  return ts.forEachChild(node, (child) => contains(child, predicate) || undefined) === true;
}

export function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

/** Strips parentheses, awaits, non-null marks and casts. */
export function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAwaitExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isAsExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** The name a call is made through: `a.b.fn()` gives `fn`, `fn()` gives `fn`. */
export function calleeName(call: ts.CallExpression): string {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
}

export function refOf(unit: SourceUnit, node: ts.Node): SourceRef {
  const start = unit.sf.getLineAndCharacterOfPosition(node.getStart(unit.sf)).line;
  const end = unit.sf.getLineAndCharacterOfPosition(node.getEnd()).line;
  const shown = Math.min(end, start + MAX_EXCERPT_LINES - 1);
  const excerpt = unit.lines.slice(start, shown + 1).join("\n").trimEnd();
  return { file: unit.file, line: start + 1, endLine: end + 1, excerpt };
}

export function compareRefs(a: SourceRef, b: SourceRef): number {
  return compareText(a.file, b.file) || a.line - b.line || a.endLine - b.endLine;
}

function functionEntry(n: ts.Node): [string, FunctionNode] | undefined {
  if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) {
    return n.body && n.name && ts.isIdentifier(n.name) ? [n.name.text, n] : undefined;
  }
  if (!ts.isVariableDeclaration(n) && !ts.isPropertyDeclaration(n)) return undefined;
  const init = n.initializer;
  const isFunction = init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
  return isFunction && ts.isIdentifier(n.name) ? [n.name.text, init] : undefined;
}

function addFirst<V>(map: Map<string, V>, key: string, value: V): void {
  if (!map.has(key)) map.set(key, value);
}

export function indexSource(file: string, text: string, isTest: boolean): SourceUnit {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const functions = new Map<string, FunctionNode>();
  const variables = new Map<string, ts.VariableDeclaration[]>();
  walk(sf, (n) => {
    const entry = functionEntry(n);
    if (entry) addFirst(functions, entry[0], entry[1]);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      variables.set(n.name.text, [...(variables.get(n.name.text) ?? []), n]);
    }
  });
  return { file, sf, isTest, lines: text.split(/\r?\n/), functions, variables };
}

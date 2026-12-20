import ts from "typescript";
import { unwrap } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";

/** Names that say nothing about which entity a variable or repository holds. */
const GENERIC_NAMES = new Set([
  "event", "evt", "e", "msg", "message", "payload", "data", "ctx", "context", "item", "entity",
  "record", "row", "result", "res", "value", "v", "x", "obj", "self", "store", "db", "repo",
  "repository", "database", "storage", "cache", "state", "status", "deps", "world", "app",
  "input", "args", "body", "request", "req", "doc", "existing", "current", "found", "next",
  "prev", "this",
]);

const READ_METHODS = new Set([
  "get", "find", "load", "read", "fetch", "lookup", "findOne", "findById", "getById", "tryGet",
]);

/** Simple English singular: `orders` to `order`, `entries` to `entry`. */
export function singularise(word: string): string {
  if (/ies$/.test(word) && word.length > 3) return `${word.slice(0, -3)}y`;
  if (/(x|ch|sh|ss)es$/.test(word)) return word.slice(0, -2);
  if (/(ss|us)$/.test(word) || !word.endsWith("s")) return word;
  return word.slice(0, -1);
}

/** The entity kind a variable or repository name suggests, or null when it is too generic. */
export function kindFromName(name: string): string | null {
  if (GENERIC_NAMES.has(name) || GENERIC_NAMES.has(name.toLowerCase())) return null;
  const lowered = name.charAt(0).toLowerCase() + name.slice(1);
  return singularise(lowered);
}

function memberName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  return ts.isPropertyAccessExpression(expr) ? expr.name.text : undefined;
}

/** `store.orders.get(id)` gives `order`. */
function kindOfRead(expr: ts.Expression): string | null {
  const call = unwrap(expr);
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return null;
  if (!READ_METHODS.has(call.expression.name.text)) return null;
  const repository = memberName(call.expression.expression);
  return repository === undefined ? null : kindFromName(repository);
}

function declarationFor(id: ts.Identifier, unit: SourceUnit): ts.VariableDeclaration | undefined {
  const position = id.getStart(unit.sf);
  const before = (unit.variables.get(id.text) ?? []).filter(
    (decl) => decl.getStart(unit.sf) <= position,
  );
  return before.at(-1);
}

function kindOfVariable(id: ts.Identifier, unit: SourceUnit): string | null {
  const init = declarationFor(id, unit)?.initializer;
  const fromRead = init ? kindOfRead(init) : null;
  return fromRead ?? kindFromName(id.text);
}

/** Infers the entity kind of an expression from where it was read or what it is called. */
export function entityKindOf(expr: ts.Expression, unit: SourceUnit): string | null {
  const inner = unwrap(expr);
  if (ts.isIdentifier(inner)) return kindOfVariable(inner, unit);
  if (ts.isPropertyAccessExpression(inner)) return kindFromName(inner.name.text);
  return ts.isCallExpression(inner) ? kindOfRead(inner) : null;
}

/** The entity kind of the repository a call goes through: `store.orders.save` gives `order`. */
export function kindOfRepositoryCall(call: ts.CallExpression): string | null {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const repository = memberName(callee.expression);
  return repository === undefined ? null : kindFromName(repository);
}

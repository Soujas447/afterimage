import ts from "typescript";
import { refOf, walk } from "./unit.ts";
import type { SourceUnit } from "./unit.ts";
import type { SourceRef } from "../model/types.ts";

/** Declared type text for each variable, parameter or property name, across the repository. */
export type TypeIndex = ReadonlyMap<string, readonly string[]>;

export interface EffectCall {
  readonly kind: string;
  readonly method: string;
  readonly ref: SourceRef;
}

const EFFECT_SUFFIXES = ["gateway", "courier", "mailer", "mail", "payments", "client"];

function newExpressionType(init: ts.Expression | undefined): string | undefined {
  if (!init || !ts.isNewExpression(init)) return undefined;
  return ts.isIdentifier(init.expression) ? init.expression.text : undefined;
}

function declaredType(n: ts.Node): [string, string] | undefined {
  const declares =
    ts.isParameter(n) ||
    ts.isVariableDeclaration(n) ||
    ts.isPropertyDeclaration(n) ||
    ts.isPropertySignature(n);
  if (!declares || !ts.isIdentifier(n.name)) return undefined;
  const initializer = "initializer" in n ? n.initializer : undefined;
  const text = n.type?.getText() ?? newExpressionType(initializer);
  return text === undefined ? undefined : [n.name.text, text];
}

export function buildTypeIndex(units: readonly SourceUnit[]): TypeIndex {
  const index = new Map<string, string[]>();
  for (const unit of units) {
    walk(unit.sf, (n) => {
      const entry = declaredType(n);
      if (entry) index.set(entry[0], [...(index.get(entry[0]) ?? []), entry[1]]);
    });
  }
  return index;
}

function endsWithEffectWord(token: string): boolean {
  const lowered = token.toLowerCase();
  return EFFECT_SUFFIXES.some((suffix) => lowered.endsWith(suffix));
}

function typeIsEffectful(typeText: string): boolean {
  return (typeText.match(/[A-Za-z0-9_$]+/g) ?? []).some(endsWithEffectWord);
}

function receiverName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  return ts.isPropertyAccessExpression(expr) ? expr.name.text : undefined;
}

function isEffectful(object: string, types: TypeIndex): boolean {
  return endsWithEffectWord(object) || (types.get(object) ?? []).some(typeIsEffectful);
}

/** The singular of an object name: `payments` -> `payment`. Names that are not plural stay. */
export function singular(name: string): string {
  if (name.endsWith("ies")) return `${name.slice(0, -3)}y`;
  if (/(sses|xes|ches|shes)$/.test(name)) return name.slice(0, -2);
  if (/(ss|us|is)$/.test(name) || !name.endsWith("s")) return name;
  return name.slice(0, -1);
}

/** A method call on a gateway-like object, kind `<singular object>.<method>`. */
export function effectOf(n: ts.Node, unit: SourceUnit, types: TypeIndex): EffectCall | undefined {
  if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return undefined;
  const object = receiverName(n.expression.expression);
  if (object === undefined || !isEffectful(object, types)) return undefined;
  const method = n.expression.name.text;
  return { kind: `${singular(object)}.${method}`, method, ref: refOf(unit, n) };
}

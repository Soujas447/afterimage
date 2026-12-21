/**
 * Orders strings by UTF-16 code unit, which is the same on every machine. Never use
 * `localeCompare` or a bare `sort()` for anything that is hashed or written to evidence:
 * the default order of a bare `sort()` is by code unit too, but linters rightly flag it.
 */
export function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

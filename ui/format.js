// Small, pure helpers for putting run values into words.

export const NOT_RECORDED = "not recorded";
export const NOT_RUN = "not run";

/** A value for display. Null, undefined and empty strings read "not recorded". */
export function shown(value, fallback = NOT_RECORDED) {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

/** An ISO time as `2026-12-20 21:41:03 UTC`, or "not recorded". */
export function when(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(iso)) return NOT_RECORDED;
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export function clock(iso) {
  return typeof iso === "string" && iso.length >= 19 ? iso.slice(11, 19) : NOT_RECORDED;
}

export function shortHash(hash) {
  return typeof hash === "string" ? hash.slice(0, 12) : NOT_RECORDED;
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const VERDICT = { confirmed: "Confirmed", suspicious: "Suspicious", "needs-review": "Needs review" };

export function verdictWord(verdict) {
  return VERDICT[verdict] ?? NOT_RECORDED;
}

/** A shape glyph that goes with a verdict, so colour never carries the meaning alone. */
export function verdictMark(verdict) {
  if (verdict === "confirmed") return "\u25A0";
  return verdict === "suspicious" ? "\u25B2" : "\u25CF";
}

export function percent(value) {
  return typeof value === "number" ? `${Math.round(value * 100)}%` : NOT_RECORDED;
}

export function json(value) {
  return JSON.stringify(value, null, 2) ?? NOT_RECORDED;
}

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mapRepository, mergeInvariants } from "./index.ts";
import { singular } from "./effects.ts";
import { withArticle } from "./wording.ts";
import type { Invariant } from "../model/types.ts";

const created: string[] = [];

after(async () => {
  for (const dir of created) await rm(dir, { recursive: true, force: true });
});

async function fixture(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "cartographer-trust-"));
  created.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const target = path.join(root, ...rel.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text, "utf8");
  }
  return root;
}

const SOURCE = `
interface PaymentGateway { refund(id: string): void; }
interface Gateways { payments: PaymentGateway; }
const TERMINAL_ORDER_STATES = ["cancelled"];
const TERMINAL_REFUND_STATES = ["completed"];

export function register(bus, store, gateways: Gateways) {
  bus.on("refund.requested", (event) => {
    const refund = store.refunds.get(event.payload.refundId);
    if (TERMINAL_REFUND_STATES.includes(refund.status)) return;
    gateways.payments.refund(event.payload.orderId);
    refund.status = "completed";
  });
  bus.on("order.cancelled", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (TERMINAL_ORDER_STATES.includes(order.status)) return;
    order.status = "cancelled";
  });
}
`;

test("an inferred effect kind uses the singular object name", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": SOURCE }));
  const refund = model.handlers.find((handler) => handler.eventType === "refund.requested");
  assert.deepEqual(refund?.effects.map((effect) => effect.kind), ["payment.refund"]);
  assert.ok(model.invariants.some((invariant) => invariant.id === "effect-once:payment.refund"));
  assert.ok(!model.invariants.some((invariant) => invariant.id.includes("payments.")));
});

test("singular drops a plural ending and leaves other names alone", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["payments", "payment"],
    ["categories", "category"],
    ["boxes", "box"],
    ["address", "address"],
    ["status", "status"],
    ["courier", "courier"],
    ["mail", "mail"],
  ];
  for (const [plural, expected] of cases) assert.equal(singular(plural), expected);
});

test("a statement says \"an order\" and \"a refund\"", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": SOURCE }));
  const statements = model.invariants.map((invariant) => invariant.statement);
  assert.ok(statements.some((statement) => statement.startsWith('Once an order reaches "cancelled"')));
  assert.ok(statements.some((statement) => statement.startsWith('Once a refund reaches "completed"')));
  assert.ok(statements.every((statement) => !/\ba (order|entity|invoice)\b/.test(statement)));
  assert.equal(withArticle("order"), "an order");
  assert.equal(withArticle("subscription"), "a subscription");
});

const stated: Invariant = {
  id: "refund-once-per-order",
  rule: { type: "effect-once", effectKind: "payment.refund" },
  statement: "A refund is sent only once.",
  origin: "stated",
  confidence: 1,
  evidence: [{ kind: "stated", detail: "Declared by the team." }],
};

function inferred(id: string, rule: Invariant["rule"], detail: string): Invariant {
  return {
    id,
    rule,
    statement: `${id} holds.`,
    origin: "inferred",
    confidence: 0.4,
    evidence: [{ kind: "declaration", detail }],
  };
}

test("a stated and an inferred invariant with the same rule merge into the stated one", () => {
  const twin = inferred("effect-once:payment.refund", stated.rule, "refund is called from handler code");
  const other = inferred("effect-once:courier.book", { type: "effect-once", effectKind: "courier.book" }, "book");
  const merged = mergeInvariants([stated], [twin, other]);
  assert.deepEqual(merged.map((invariant) => invariant.id), ["refund-once-per-order", "effect-once:courier.book"]);
  const [first] = merged;
  assert.equal(first?.origin, "stated");
  assert.equal(first?.statement, stated.statement);
  assert.equal(first?.confidence, 1);
  assert.deepEqual(first?.evidence.map((item) => item.kind), ["stated", "declaration"]);
});

test("merging is not fooled by a different rule on the same kind, and repeats no evidence", () => {
  const terminal = inferred("terminal-state:refund:payment.refund", { type: "terminal-state", entityKind: "payment.refund", state: "x" }, "t");
  const twin = inferred("effect-once:payment.refund", stated.rule, "same");
  const merged = mergeInvariants([stated], [terminal, twin]);
  assert.equal(merged.length, 2);
  const again = mergeInvariants(merged.slice(0, 1), [twin]);
  assert.equal(again[0]?.evidence.length, 2);
  assert.deepEqual(mergeInvariants([], [twin]), [twin]);
});

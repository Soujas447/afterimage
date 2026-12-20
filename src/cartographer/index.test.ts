import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mapRepository } from "./index.ts";
import type { HandlerInfo, Invariant } from "../model/types.ts";

const created: string[] = [];

after(async () => {
  for (const dir of created) await rm(dir, { recursive: true, force: true });
});

async function fixture(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "cartographer-"));
  created.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const target = path.join(root, ...rel.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text, "utf8");
  }
  return root;
}

function handlerFor(handlers: readonly HandlerInfo[], eventType: string): HandlerInfo {
  const found = handlers.find((handler) => handler.eventType === eventType);
  assert.ok(found, `no handler for ${eventType}`);
  return found;
}

function invariantFor(invariants: readonly Invariant[], id: string): Invariant {
  const found = invariants.find((invariant) => invariant.id === id);
  assert.ok(found, `no invariant ${id}`);
  return found;
}

const HANDLERS = `
interface PaymentGateway { refund(id: string): Promise<void>; }
interface Gateways { payment: PaymentGateway; }
const TERMINAL_ORDER_STATES = new Set(["cancelled", "refunded"]);

export function register(bus, store, gateways: Gateways, publish) {
  bus.on("order.cancelled", (event) => {
    const order = store.orders.get(event.payload.orderId);
    if (TERMINAL_ORDER_STATES.has(order.status)) return;
    order.status = "cancelled";
    store.orders.save(order);
    publish("order.closed", {}, event);
  });
  bus.on("refund.requested", async (event) => {
    const order = store.orders.get(event.payload.orderId);
    await gateways.payment.refund(order.id);
    store.refunds.save({ id: event.id, status: "requested" });
    store.orders.save({ ...order, status: "refunded" });
  });
  bus.subscribe("mail.requested", sendMail);
  bus.handle("payment.captured", handlePaid);
}

function sendMail(event) {
  if (seen.has(event.id)) return;
  seen.add(event.id);
  mailer.send(event.payload.to);
}

function handlePaid(event) {
  markPaid(event);
}

function markPaid(event) {
  const order = store.orders.get(event.payload.orderId);
  order.status = "paid";
  dispatch("order.paid", {});
  deeper(event);
}

function deeper(event) {
  emit("too.deep", {});
}
`;

const TEST_FILE = `
import { test } from "node:test";
bus.on("test.only.event", () => {});
test("a cancelled order stays cancelled when cancelled twice", () => {});
test("renders the page", () => {});
`;

test("a repository without handlers yields an empty model", async () => {
  const root = await fixture({ "src/util.ts": "export const add = (a: number, b: number) => a + b;\n" });
  const model = await mapRepository(root);
  assert.deepEqual(model.handlers, []);
  assert.deepEqual(model.invariants, []);
  assert.equal(model.filesScanned, 1);
});

test("only .ts, .js and .mjs files outside skipped folders are scanned", async () => {
  const handler = `bus.on("x.y", () => {});\n`;
  const root = await fixture({
    "a.ts": handler,
    "b.js": handler,
    "c.mjs": handler,
    "notes.md": handler,
    "node_modules/pkg/index.js": handler,
    ".hidden/h.ts": handler,
    "afterimage.target.ts": handler,
    "sub/afterimage.target.mjs": handler,
    "sub/deep/d.ts": handler,
  });
  const model = await mapRepository(root);
  assert.equal(model.filesScanned, 4);
  assert.deepEqual(
    model.handlers.map((handler) => handler.ref.file),
    ["a.ts", "b.js", "c.mjs", "sub/deep/d.ts"],
  );
});

test("on, subscribe and handle register handlers inline or by same-file function", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": HANDLERS }));
  assert.deepEqual(
    model.handlers.map((handler) => handler.eventType),
    ["mail.requested", "order.cancelled", "payment.captured", "refund.requested"],
  );
});

test("case clauses of switch (event.type) are handlers, including fall-through labels", async () => {
  const source = `
export function route(event, order) {
  switch (event.type) {
    case "shipment.requested":
    case "shipment.retried":
      order.status = "shipped";
      publish("shipment.booked", {});
      break;
    case "shipment.delivered":
      order.status = "delivered";
      break;
    default:
      break;
  }
  switch (event.kind) {
    case "ignored":
      order.status = "nope";
  }
}
`;
  const model = await mapRepository(await fixture({ "route.ts": source }));
  assert.deepEqual(
    model.handlers.map((handler) => handler.eventType),
    ["shipment.delivered", "shipment.requested", "shipment.retried"],
  );
  const requested = handlerFor(model.handlers, "shipment.requested");
  assert.deepEqual(requested.emits, ["shipment.booked"]);
  assert.deepEqual(requested.writes.map((w) => w.state), ["shipped"]);
  assert.equal(requested.ref.line, 4);
  assert.equal(handlerFor(model.handlers, "shipment.retried").ref.line, 5);
});

test("handlers report emits, writes, guards, effects and entity kinds", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": HANDLERS }));
  const cancelled = handlerFor(model.handlers, "order.cancelled");
  assert.deepEqual(cancelled.emits, ["order.closed"]);
  assert.deepEqual(
    cancelled.writes.map((w) => [w.entityKind, w.state]),
    [["order", "cancelled"]],
  );
  assert.deepEqual(
    cancelled.guards.map((g) => g.expression),
    ["TERMINAL_ORDER_STATES.has(order.status)"],
  );
  const refund = handlerFor(model.handlers, "refund.requested");
  assert.deepEqual(
    refund.writes.map((w) => [w.entityKind, w.state]),
    [
      ["refund", "requested"],
      ["order", "refunded"],
    ],
  );
  assert.deepEqual(refund.effects.map((e) => e.kind), ["payment.refund"]);
});

test("a handler that has no state reads has a null entity kind", async () => {
  const source = `bus.on("a.b", (event) => { event.status = "x"; thing.status = "y"; });\n`;
  const model = await mapRepository(await fixture({ "a.ts": source }));
  assert.deepEqual(
    handlerFor(model.handlers, "a.b").writes.map((w) => [w.entityKind, w.state]),
    [
      [null, "x"],
      ["thing", "y"],
    ],
  );
});

test("calls into same-file functions are followed one level deep only", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": HANDLERS }));
  const paid = handlerFor(model.handlers, "payment.captured");
  assert.deepEqual(paid.emits, ["order.paid"]);
  assert.deepEqual(paid.writes.map((w) => [w.entityKind, w.state]), [["order", "paid"]]);
});

test("a dedupe check on the event id is detected, and its absence is reported", async () => {
  const model = await mapRepository(await fixture({ "src/handlers.ts": HANDLERS }));
  assert.equal(handlerFor(model.handlers, "mail.requested").dedupes, true);
  assert.deepEqual(handlerFor(model.handlers, "mail.requested").effects.map((e) => e.kind), ["mailer.send"]);
  assert.equal(handlerFor(model.handlers, "refund.requested").dedupes, false);
});

test("a correctly deduped handler produces no invariant by itself", async () => {
  const source = `
bus.on("mail.requested", (event) => {
  if (processedIds.has(event.id)) return;
  processedIds.add(event.id);
  mailer.send(event.payload.to);
});
`;
  const model = await mapRepository(await fixture({ "mail.ts": source }));
  assert.equal(handlerFor(model.handlers, "mail.requested").dedupes, true);
  assert.deepEqual(model.invariants, []);
});

test("terminal-state evidence merges declaration, guard and test with rising confidence", async () => {
  const root = await fixture({
    "src/handlers.ts": HANDLERS,
    "src/orders.test.ts": TEST_FILE,
  });
  const { invariants } = await mapRepository(root);
  const cancelled = invariantFor(invariants, "terminal-state:order:cancelled");
  assert.deepEqual(cancelled.rule, { type: "terminal-state", entityKind: "order", state: "cancelled" });
  assert.equal(cancelled.origin, "inferred");
  assert.equal(cancelled.confidence, 0.9);
  assert.deepEqual(cancelled.evidence.map((e) => e.kind), ["declaration", "guard", "test"]);
  const refunded = invariantFor(invariants, "terminal-state:order:refunded");
  assert.equal(refunded.confidence, 0.75);
  assert.deepEqual(refunded.evidence.map((e) => e.kind), ["declaration", "guard"]);
});

test("one kind of evidence gives confidence 0.45", async () => {
  const source = `const FINAL_REFUND_STATES = ["completed"];\n`;
  const { invariants } = await mapRepository(await fixture({ "refunds.ts": source }));
  const refund = invariantFor(invariants, "terminal-state:refund:completed");
  assert.equal(refund.confidence, 0.45);
  assert.deepEqual(refund.evidence.map((e) => e.kind), ["declaration"]);
  assert.equal(refund.evidence[0]?.ref?.line, 1);
});

test("an inline early-return guard on a terminal state is guard evidence", async () => {
  const source = `
bus.on("shipment.delivered", (event) => {
  const shipment = store.shipments.get(event.payload.id);
  if (shipment.status === "delivered") {
    return;
  }
  shipment.status = "delivered";
});
`;
  const { invariants } = await mapRepository(await fixture({ "s.ts": source }));
  const delivered = invariantFor(invariants, "terminal-state:shipment:delivered");
  assert.deepEqual(delivered.evidence.map((e) => e.kind), ["guard"]);
  assert.equal(delivered.confidence, 0.45);
});

test("a test title about staying in a state is test evidence", async () => {
  const root = await fixture({
    "app.ts": `bus.on("order.cancelled", () => { const order = store.orders.get(1); order.status = "cancelled"; });\n`,
    "app.test.ts": `test("an order remains cancelled after a late payment", () => {});\ntest("cancelled orders are listed", () => {});\n`,
  });
  const { invariants } = await mapRepository(root);
  assert.equal(invariants.length, 1);
  assert.deepEqual(invariants[0]?.evidence.map((e) => e.kind), ["test"]);
  assert.equal(invariants[0]?.id, "terminal-state:order:cancelled");
});

test("guards on non-terminal states create no invariant", async () => {
  const source = `
bus.on("payment.captured", (event) => {
  const order = store.orders.get(event.payload.orderId);
  if (order.status === "pending") return;
  if (order.status !== "paid") { return; }
  if (order.status === "pending" && event.late) return;
  order.status = "paid";
});
`;
  const model = await mapRepository(await fixture({ "p.ts": source }));
  assert.deepEqual(model.invariants, []);
  assert.equal(handlerFor(model.handlers, "payment.captured").guards.length, 3);
});

test("a guard that does not return early creates no invariant", async () => {
  const source = `
bus.on("x.y", () => {
  if (order.status === "cancelled") { log("skipped"); }
});
`;
  const model = await mapRepository(await fixture({ "x.ts": source }));
  assert.deepEqual(model.invariants, []);
});

test("effect-once is inferred for once-only methods, with declaration evidence and 0.4", async () => {
  const source = `
bus.on("refund.requested", async (event) => {
  await gateways.paymentGateway.refund(event.id);
  await gateways.paymentGateway.refund(event.id);
  await mailer.send(event.id);
  await courierClient.book(event.id);
  await orders.capture(event.id);
});
`;
  const { invariants } = await mapRepository(await fixture({ "r.ts": source }));
  assert.deepEqual(
    invariants.map((invariant) => invariant.id),
    ["effect-once:courierClient.book", "effect-once:paymentGateway.refund"],
  );
  const refund = invariantFor(invariants, "effect-once:paymentGateway.refund");
  assert.deepEqual(refund.rule, { type: "effect-once", effectKind: "paymentGateway.refund" });
  assert.equal(refund.confidence, 0.4);
  assert.deepEqual(refund.evidence.map((e) => e.kind), ["declaration", "declaration"]);
  assert.deepEqual(refund.evidence.map((e) => e.ref?.line), [3, 4]);
});

test("references use 1-based lines and cap excerpts at 12 lines", async () => {
  const filler = Array.from({ length: 20 }, (_, i) => `  note(${i});`).join("\n");
  const source = `\nbus.on("long.one", (event) => {\n${filler}\n});\n`;
  const model = await mapRepository(await fixture({ "long.ts": source }));
  const { ref } = handlerFor(model.handlers, "long.one");
  assert.equal(ref.file, "long.ts");
  assert.equal(ref.line, 2);
  assert.equal(ref.endLine, 23);
  assert.equal(ref.excerpt.split("\n").length, 12);
  assert.ok(ref.excerpt.startsWith('bus.on("long.one"'));
});

test("test files contribute no handlers, and output is identical across runs", async () => {
  const root = await fixture({
    "src/handlers.ts": HANDLERS,
    "src/orders.test.ts": TEST_FILE,
    "src/a.ts": `bus.on("a.first", () => {});\n`,
  });
  const first = await mapRepository(root);
  const second = await mapRepository(root);
  assert.deepEqual(first, second);
  assert.equal(first.filesScanned, 3);
  assert.ok(!first.handlers.some((handler) => handler.eventType === "test.only.event"));
  const types = first.handlers.map((handler) => handler.eventType);
  assert.deepEqual(types, [...types].sort());
  const ids = first.invariants.map((invariant) => invariant.id);
  assert.deepEqual(ids, [...ids].sort());
});

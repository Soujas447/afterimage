import { test } from "node:test";
import assert from "node:assert/strict";
import { DeliveryCapError, MAX_DELIVERIES, executeHistory, listsEveryEvent } from "./execute.ts";
import {
  adapterOf,
  cancelFlow,
  capturePayment,
  correctHandlers,
  event,
  flaky,
  once,
  orderFlow,
  payFlow,
} from "./fixtures.ts";
import type { Handler } from "./fixtures.ts";

const correct = adapterOf("correct", correctHandlers, [orderFlow]);

function seqOfIds(history: Awaited<ReturnType<typeof executeHistory>>): string[] {
  return history.deliveries.map((delivery) => delivery.event.id);
}

test("the nominal run delivers each event once, in order, and records effects", async () => {
  const history = await executeHistory(correct, orderFlow, []);
  assert.deepEqual(seqOfIds(history), ["o-1", "pay-1", "note-1", "ship-1"]);
  assert.ok(history.deliveries.every((d) => d.acknowledged && d.cause === "nominal"));
  assert.deepEqual(history.deliveries[1]?.transitions.map((t) => [t.from, t.to]), [["placed", "paid"]]);
  assert.deepEqual(history.deliveries[0]?.transitions.map((t) => t.from), [null]);
  assert.deepEqual(history.deliveries[1]?.effects.map((e) => e.kind), ["charge"]);
});

test("each run starts from a fresh world", async () => {
  const first = await executeHistory(correct, orderFlow, []);
  const second = await executeHistory(correct, orderFlow, []);
  assert.deepEqual(first, second);
});

test("a duplicate is delivered right after the named event", async () => {
  const history = await executeHistory(correct, orderFlow, [
    { type: "duplicate", eventId: "o-1", afterEventId: "pay-1" },
  ]);
  assert.deepEqual(seqOfIds(history), ["o-1", "pay-1", "o-1", "note-1", "ship-1"]);
  assert.equal(history.deliveries[2]?.cause, "duplicate");
  assert.deepEqual(history.deliveries[2]?.transitions, []);
});

test("delay and reorder move events and label the delivery", async () => {
  const delayed = await executeHistory(correct, cancelFlow, [
    { type: "delay", eventId: "o-1", afterEventId: "c-1" },
  ]);
  assert.deepEqual(seqOfIds(delayed), ["c-1", "o-1"]);
  assert.equal(delayed.deliveries[1]?.cause, "delay");
  const reordered = await executeHistory(correct, orderFlow, [
    { type: "reorder", eventId: "ship-1", beforeEventId: "o-1" },
  ]);
  assert.equal(reordered.deliveries[0]?.event.id, "ship-1");
  assert.equal(reordered.deliveries[0]?.cause, "reorder");
});

test("an event that throws is redelivered at the end, at most three attempts", async () => {
  const always = adapterOf("always", { ...correctHandlers, PaymentCaptured: flaky(99, capturePayment) }, [payFlow]);
  const history = await executeHistory(always, payFlow, []);
  const attempts = history.deliveries.filter((d) => d.event.id === "pay-1");
  assert.deepEqual(attempts.map((d) => [d.attempt, d.acknowledged, d.cause]), [
    [1, false, "nominal"],
    [2, false, "redelivery"],
    [3, false, "redelivery"],
  ]);
  assert.equal(attempts[0]?.error, "temporarily unavailable");
  assert.equal(seqOfIds(history).at(-1), "pay-1");
  assert.equal(history.deliveries.length, 5);
});

test("a thrower that recovers on redelivery ends in the normal state", async () => {
  const recovers = adapterOf("recovers", { ...correctHandlers, PaymentCaptured: flaky(1, once(capturePayment)) }, [payFlow]);
  const history = await executeHistory(recovers, payFlow, []);
  assert.deepEqual(seqOfIds(history), ["o-1", "pay-1", "note-1", "pay-1"]);
  assert.equal(history.deliveries.at(-1)?.acknowledged, true);
  assert.equal(history.final.entities[0]?.state, "paid");
});

test("crash-before-ack runs the handler, loses the acknowledgement and redelivers at once", async () => {
  const history = await executeHistory(correct, orderFlow, [{ type: "crash-before-ack", eventId: "pay-1" }]);
  assert.deepEqual(seqOfIds(history), ["o-1", "pay-1", "pay-1", "note-1", "ship-1"]);
  const [lost, retry] = [history.deliveries[1], history.deliveries[2]];
  assert.equal(lost?.acknowledged, false);
  assert.match(lost?.error ?? "", /crash-before-ack/);
  assert.equal(lost?.transitions.length, 1);
  assert.equal(lost?.effects.length, 1);
  assert.equal(retry?.cause, "redelivery");
  assert.equal(retry?.attempt, 2);
});

test("events the world emits are queued after the current position", async () => {
  const emitting: Handler = (_store, incoming) => [event(`${incoming.id}-child`, "Child", [incoming.id])];
  const adapter = adapterOf("emitting", { Root: emitting, Child: () => [] }, []);
  const scenario = { id: "s", title: "s", events: [event("r", "Root"), event("other", "Other")] };
  const history = await executeHistory(adapter, scenario, []);
  assert.deepEqual(seqOfIds(history), ["r", "r-child", "other"]);
});

test("an emitted event that is already scheduled uses the scheduled copy", async () => {
  const emitting: Handler = () => [event("c", "Child", ["r"])];
  const adapter = adapterOf("emitting", { Root: emitting, Child: () => [] }, []);
  const scenario = {
    id: "s",
    title: "s",
    events: [event("r", "Root"), event("x", "Other"), event("c", "Child", ["r"])],
  };
  assert.deepEqual(seqOfIds(await executeHistory(adapter, scenario, [])), ["r", "x", "c"]);
  const reordered = await executeHistory(adapter, scenario, [{ type: "reorder", eventId: "c", beforeEventId: "r" }]);
  assert.deepEqual(seqOfIds(reordered), ["c", "r", "x"]);
});

test("a run that never stops is reported once it passes the delivery cap", async () => {
  const spin: Handler = (store, incoming) => {
    const next = (store.counters.get("n") ?? 0) + 1;
    store.counters.set("n", next);
    return [event(`spin-${next}`, "Spin", [incoming.id])];
  };
  const adapter = adapterOf("spin", { Spin: spin }, []);
  const scenario = { id: "s", title: "s", events: [event("spin-0", "Spin")] };
  await assert.rejects(executeHistory(adapter, scenario, []), (error: unknown) => {
    return error instanceof DeliveryCapError && error.message.includes(String(MAX_DELIVERIES));
  });
});

test("an order that is not a permutation of the scenario is rejected", async () => {
  await assert.rejects(executeHistory(correct, orderFlow, [], ["o-1"]), /exactly once/);
  await assert.rejects(executeHistory(correct, orderFlow, [], ["o-1", "pay-1", "note-1", "nope"]), /unknown event/);
});

test("a delivery order must name every event of the scenario exactly once", () => {
  const ids = orderFlow.events.map((item) => item.id);
  assert.equal(listsEveryEvent(orderFlow, ids), true);
  assert.equal(listsEveryEvent(orderFlow, [...ids].reverse()), true);
  assert.equal(listsEveryEvent(orderFlow, ids.slice(1)), false, "an event a delay moved is missing");
  assert.equal(listsEveryEvent(orderFlow, [...ids.slice(1), ids[1] ?? ""]), false);
  assert.equal(listsEveryEvent(orderFlow, [...ids.slice(1), "unknown"]), false);
});

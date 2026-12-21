import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("evidence added after resolution does not change the terminal dispute state", () => {
  const app = startApp();
  send(app, "dispute.opened", { disputeId: "d-1" });
  send(app, "dispute.resolved", { disputeId: "d-1", outcome: "refund" });

  send(app, "dispute.evidence-added", { disputeId: "d-1" });

  assert.deepEqual(app.store.disputes.get("d-1"), {
    id: "d-1",
    outcome: "refund",
    status: "resolved",
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { send, startApp } from "../testing.ts";

test("a timed-out verification does not leave the approved terminal state", () => {
  const app = startApp();
  send(app, "verification.started", { verificationId: "v-1" });
  send(app, "verification.approved", { verificationId: "v-1" });
  send(app, "verification.timed-out", { verificationId: "v-1" });

  assert.equal(app.store.verifications.get("v-1")?.status, "approved");
});

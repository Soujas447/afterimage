import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import adapter from "../../targets/marketplace/afterimage.target.ts";
import { mapRepository, mergeInvariants } from "../cartographer/index.ts";
import { compareText } from "../compare.ts";
import { investigateAll } from "./investigateAll.ts";

const root = fileURLToPath(new URL("../../targets/marketplace", import.meta.url));

/** Every seeded fault: the rule it breaks and the event being handled when it does. */
const SEEDED = [
  "once:bank.transfer payout.approved",
  "once:card.charge sale.created",
  "once:card.refund return.received",
  "once:carrier.buyLabel return.requested",
  "once:voucher.issue reward.unlocked",
  "terminal-state:auction:closed bid.placed",
  "terminal-state:booking:expired booking.paid",
  "terminal-state:dispute:resolved dispute.evidence-added",
  "terminal-state:giftCard:redeemed gift-card.activated",
  "terminal-state:invoice:paid invoice.reminder-due",
  "terminal-state:parcel:delivered parcel.scanned",
  "terminal-state:verification:approved verification.timed-out",
];

test("every seeded marketplace fault is confirmed, and no handler that behaves is", async () => {
  const { invariants: inferred } = await mapRepository(root);
  const invariants = mergeInvariants(adapter.statedInvariants, inferred);
  const report = await investigateAll(adapter, { invariants, budget: 100 });

  const confirmed = report.findings.filter((finding) => finding.verdict === "confirmed");
  const broken = confirmed.map((finding) => {
    const handling = finding.title.split("while handling ")[1]?.replace(/\.$/, "");
    return `${finding.invariantId} ${handling}`;
  });
  assert.deepEqual(broken.sort(compareText), SEEDED);
  for (const finding of confirmed) {
    assert.deepEqual(finding.minimal.reproductions, { attempted: 3, matched: 3 }, finding.title);
  }
});

import { SimulatedCrash } from "../../src/model/types.ts";
import type { Effect, Entity, Invariant, Scenario, TargetAdapter, World } from "../../src/model/types.ts";
import { createMarket } from "./src/app.ts";
import { deriveEvent } from "./src/bus.ts";
import type { EventMap, EventType, MarketEvent } from "./src/bus.ts";
import { Table } from "./src/store.ts";
import type { MarketStore } from "./src/store.ts";

/** Builds the events of one scenario, in the order they normally happen. */
class Flow {
  readonly #events: MarketEvent[] = [];
  readonly #name: string;

  constructor(name: string) {
    this.#name = name;
  }

  /** An event from outside the marketplace. `after` holds the events that caused it. */
  arrives<K extends EventType>(type: K, payload: EventMap[K], after: readonly MarketEvent[] = []): MarketEvent {
    const position = this.#events.length;
    return this.#add({
      id: `${this.#name}-${position}`,
      type,
      source: "outside",
      correlationId: this.#name,
      causationIds: after.map((cause) => cause.id),
      occurredAt: position * 100,
      payload: { ...payload },
    });
  }

  /** An event the handler of `cause` emits. */
  emits<K extends EventType>(type: K, payload: EventMap[K], cause: MarketEvent): MarketEvent {
    return this.#add(deriveEvent(type, payload, cause));
  }

  scenario(title: string): Scenario {
    return { id: this.#name, title, events: this.#events };
  }

  #add(event: MarketEvent): MarketEvent {
    this.#events.push(event);
    return event;
  }
}

function booking(): Scenario {
  const flow = new Flow("booking-paid");
  const bookingId = "b-1";
  const requested = flow.arrives("booking.requested", { bookingId, listingId: "l-9" });
  flow.arrives("booking.paid", { bookingId }, [requested]);
  flow.arrives("booking.expired", { bookingId }, [requested]);
  return flow.scenario("A guest pays for a booking close to the end of its hold");
}

function invoice(): Scenario {
  const flow = new Flow("invoice-reminded");
  const invoiceId = "i-1";
  const issued = flow.arrives("invoice.issued", { invoiceId, amount: 1200 });
  flow.arrives("invoice.reminder-due", { invoiceId }, [issued]);
  flow.arrives("invoice.paid", { invoiceId }, [issued]);
  return flow.scenario("A seller pays an invoice around the day of its reminder");
}

function payout(): Scenario {
  const flow = new Flow("payout-settled");
  const payoutId = "p-1";
  const requested = flow.arrives("payout.requested", { payoutId, amount: 8000 });
  const approved = flow.arrives("payout.approved", { payoutId }, [requested]);
  flow.arrives("payout.settled", { payoutId }, [approved]);
  return flow.scenario("A payout is approved, sent to the bank and settled");
}

function auction(): Scenario {
  const flow = new Flow("auction-sold");
  const auctionId = "a-1";
  const opened = flow.arrives("auction.opened", { auctionId, reserve: 50 });
  flow.arrives("bid.placed", { auctionId, bidder: "ann", amount: 80 }, [opened]);
  flow.arrives("bid.placed", { auctionId, bidder: "bob", amount: 95 }, [opened]);
  const closed = flow.arrives("auction.closed", { auctionId }, [opened]);
  flow.emits("sale.created", { auctionId, bidder: "bob", amount: 95 }, closed);
  return flow.scenario("Two bidders compete and the auction closes on schedule with a sale");
}

function reward(): Scenario {
  const flow = new Flow("reward-unlocked");
  const purchased = flow.arrives("purchase.completed", { accountId: "c-1", purchaseId: "u-1", points: 100 });
  flow.arrives("reward.unlocked", { accountId: "c-1", rewardId: "w-1" }, [purchased]);
  return flow.scenario("A purchase earns points and unlocks a voucher");
}

function dispute(): Scenario {
  const flow = new Flow("dispute-resolved");
  const disputeId = "d-1";
  const opened = flow.arrives("dispute.opened", { disputeId });
  flow.arrives("dispute.evidence-added", { disputeId }, [opened]);
  flow.arrives("dispute.resolved", { disputeId, outcome: "refund" }, [opened]);
  return flow.scenario("A buyer adds evidence and support resolves the dispute");
}

function itemReturn(): Scenario {
  const flow = new Flow("return-refunded");
  const returnId = "r-1";
  const requested = flow.arrives("return.requested", { returnId, amount: 4500 });
  flow.arrives("return.received", { returnId }, [requested]);
  flow.arrives("return.waived", { returnId }, [requested]);
  return flow.scenario("A buyer posts an item back while support looks at waiving the return");
}

function verification(): Scenario {
  const flow = new Flow("verification-timed-out");
  const verificationId = "v-1";
  const started = flow.arrives("verification.started", { verificationId });
  flow.arrives("verification.timed-out", { verificationId }, [started]);
  flow.arrives("verification.approved", { verificationId }, [started]);
  return flow.scenario("A seller's papers are approved around the verification deadline");
}

function giftCard(): Scenario {
  const flow = new Flow("gift-card-redeemed");
  const giftCardId = "g-1";
  const purchased = flow.arrives("gift-card.purchased", { giftCardId, amount: 2500 });
  const activated = flow.arrives("gift-card.activated", { giftCardId }, [purchased]);
  flow.arrives("gift-card.redeemed", { giftCardId }, [activated]);
  return flow.scenario("A gift card is bought, activated and spent");
}

function parcel(): Scenario {
  const flow = new Flow("parcel-delivered");
  const parcelId = "x-1";
  const dispatched = flow.arrives("parcel.dispatched", { parcelId });
  flow.arrives("parcel.scanned", { parcelId, depot: "north" }, [dispatched]);
  flow.arrives("parcel.delivered", { parcelId }, [dispatched]);
  return flow.scenario("A parcel is scanned at a depot and delivered");
}

function once(effectKind: string, statement: string): Invariant {
  return {
    id: `once:${effectKind}`,
    rule: { type: "effect-once", effectKind },
    statement,
    origin: "stated",
    confidence: 1,
    evidence: [{ kind: "stated", detail: "Declared by the marketplace team." }],
  };
}

const statedInvariants: readonly Invariant[] = [
  once("bank.transfer", "A payout is transferred to the seller's bank only once."),
  once("card.charge", "The winner of an auction is charged only once."),
  once("card.refund", "A return is refunded only once."),
  once("carrier.buyLabel", "Only one shipping label is bought for a return."),
  once("voucher.issue", "A reward issues only one voucher."),
];

/** The table `giftCards` holds entities of kind `giftCard`. */
function entitiesOf(store: MarketStore): Entity[] {
  const tables: [string, unknown][] = Object.entries(store);
  return tables.flatMap(([name, table]) => {
    if (!(table instanceof Table)) return [];
    return table.list().map(({ id, status, ...fields }) => ({ kind: name.slice(0, -1), id, state: status, fields }));
  });
}

function createWorld(): World {
  const effects: Effect[] = [];
  let current = "";
  let callsLeft = Number.POSITIVE_INFINITY;
  const market = createMarket((call) => {
    effects.push({ ...call, eventId: current });
    callsLeft -= 1;
    if (callsLeft === 0) throw new SimulatedCrash();
  });
  return {
    async deliver(event, options) {
      current = event.id;
      callsLeft = options?.crashAfterEffect ?? Number.POSITIVE_INFINITY;
      return market.bus.dispatch(event);
    },
    snapshot: () => ({ entities: entitiesOf(market.store), effects: [...effects] }),
  };
}

const adapter: TargetAdapter = {
  name: "marketplace",
  createWorld,
  scenarios: [
    booking(), invoice(), payout(), auction(), reward(),
    dispute(), itemReturn(), verification(), giftCard(), parcel(),
  ],
  statedInvariants,
};

export default adapter;

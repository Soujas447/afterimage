export interface EventMap {
  "booking.requested": { bookingId: string; listingId: string };
  "booking.paid": { bookingId: string };
  "booking.expired": { bookingId: string };
  "booking.cancelled": { bookingId: string };
  "invoice.issued": { invoiceId: string; amount: number };
  "invoice.paid": { invoiceId: string };
  "invoice.reminder-due": { invoiceId: string };
  "invoice.voided": { invoiceId: string };
  "payout.requested": { payoutId: string; amount: number };
  "payout.approved": { payoutId: string };
  "payout.settled": { payoutId: string };
  "auction.opened": { auctionId: string; reserve: number };
  "bid.placed": { auctionId: string; bidder: string; amount: number };
  "auction.closed": { auctionId: string };
  "sale.created": { auctionId: string; bidder: string; amount: number };
  "purchase.completed": { accountId: string; purchaseId: string; points: number };
  "reward.unlocked": { accountId: string; rewardId: string };
  "dispute.opened": { disputeId: string };
  "dispute.evidence-added": { disputeId: string };
  "dispute.resolved": { disputeId: string; outcome: string };
  "return.requested": { returnId: string; amount: number };
  "return.received": { returnId: string };
  "return.waived": { returnId: string };
  "verification.started": { verificationId: string };
  "verification.approved": { verificationId: string };
  "verification.timed-out": { verificationId: string };
  "gift-card.purchased": { giftCardId: string; amount: number };
  "gift-card.activated": { giftCardId: string };
  "gift-card.redeemed": { giftCardId: string };
  "parcel.dispatched": { parcelId: string };
  "parcel.scanned": { parcelId: string; depot: string };
  "parcel.delivered": { parcelId: string };
}

export type EventType = keyof EventMap;

export interface MarketEvent<P = Readonly<Record<string, unknown>>> {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly correlationId: string;
  readonly causationIds: readonly string[];
  readonly occurredAt: number;
  readonly payload: P;
}

type AnyHandler = (event: MarketEvent<never>) => void;

/** The event a handler emits. Its id depends only on the cause and the type, so a rerun emits the same event. */
export function deriveEvent<K extends EventType>(type: K, payload: EventMap[K], cause: MarketEvent<unknown>): MarketEvent {
  const { id, correlationId, occurredAt } = cause;
  return {
    id: `${id}:${type}`,
    type,
    source: "marketplace",
    correlationId,
    causationIds: [id],
    occurredAt: occurredAt + 1,
    payload: { ...payload },
  };
}

export class MarketBus {
  readonly #handlers = new Map<string, AnyHandler>();
  #emitted: MarketEvent[] = [];

  /** Each event type has exactly one handler. */
  on<K extends EventType>(type: K, handler: (event: MarketEvent<EventMap[K]>) => void): void {
    if (this.#handlers.has(type)) throw new Error(`${type} already has a handler`);
    this.#handlers.set(type, handler as AnyHandler);
  }

  publish<K extends EventType>(type: K, payload: EventMap[K], cause: MarketEvent<unknown>): void {
    this.#emitted.push(deriveEvent(type, payload, cause));
  }

  /** Runs the handler and returns what it emitted. Nothing is emitted when it throws. */
  dispatch(event: MarketEvent): readonly MarketEvent[] {
    this.#emitted = [];
    this.#handlers.get(event.type)?.(event as MarketEvent<never>);
    return this.#emitted;
  }
}

import type {
  Account, Auction, Booking, Dispute, GiftCard, Invoice, ItemReturn, Parcel, Payout, Verification,
} from "./domain.ts";

/** Hands out copies, so a change lasts only once it is saved. */
export class Table<T extends { id: string; status: string }> {
  readonly #byId: Record<string, T> = {};

  get(id: string): T | undefined {
    const found = this.#byId[id];
    return found && structuredClone(found);
  }

  save(value: T): void {
    this.#byId[value.id] = structuredClone(value);
  }

  list(): T[] {
    return structuredClone(Object.values(this.#byId));
  }
}

/** Every table, plus the ids of the events a handler has finished with. */
export class MarketStore {
  readonly accounts = new Table<Account>();
  readonly auctions = new Table<Auction>();
  readonly bookings = new Table<Booking>();
  readonly disputes = new Table<Dispute>();
  readonly giftCards = new Table<GiftCard>();
  readonly invoices = new Table<Invoice>();
  readonly itemReturns = new Table<ItemReturn>();
  readonly parcels = new Table<Parcel>();
  readonly payouts = new Table<Payout>();
  readonly verifications = new Table<Verification>();
  readonly handled = new Set<string>();
}

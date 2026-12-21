import type { Market } from "../app.ts";
import { TERMINAL_AUCTION_STATES } from "../domain.ts";

export function registerAuctions({ bus, store, gateways }: Market): void {
  /** The house holds the first bid at the reserve, so a lot nobody wants is bought back. */
  bus.on("auction.opened", ({ payload }) => {
    if (store.auctions.get(payload.auctionId)) return;
    store.auctions.save({ id: payload.auctionId, highest: payload.reserve, leader: "house", status: "open" });
  });

  bus.on("bid.placed", ({ payload }) => {
    const auction = store.auctions.get(payload.auctionId);
    if (!auction || TERMINAL_AUCTION_STATES.includes(auction.status) || payload.amount <= auction.highest) return;
    auction.highest = payload.amount;
    auction.leader = payload.bidder;
    auction.status = "bidding";
    store.auctions.save(auction);
  });

  bus.on("auction.closed", (event) => {
    const auction = store.auctions.get(event.payload.auctionId);
    if (!auction || TERMINAL_AUCTION_STATES.includes(auction.status)) return;
    auction.status = "closed";
    store.auctions.save(auction);
    bus.publish("sale.created", { auctionId: auction.id, bidder: auction.leader, amount: auction.highest }, event);
  });

  bus.on("sale.created", (event) => {
    if (store.handled.has(event.id)) return;
    store.handled.add(event.id);
    gateways.card.charge(event.payload.auctionId, event.payload.amount);
  });
}

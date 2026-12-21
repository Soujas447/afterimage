export interface Booking { id: string; listingId: string; status: "held" | "confirmed" | "expired" | "cancelled" }
export interface Invoice { id: string; amount: number; status: "issued" | "overdue" | "paid" | "void" }
export interface Payout { id: string; amount: number; status: "requested" | "sent" | "settled" }
export interface Auction { id: string; highest: number; leader: string; status: "open" | "bidding" | "closed" }
export interface Account { id: string; points: number; status: "active" }
export interface Dispute { id: string; outcome: string; status: "open" | "under-review" | "resolved" }
export interface ItemReturn { id: string; amount: number; status: "requested" | "received" | "waived" }
export interface Verification { id: string; status: "pending" | "approved" | "expired" }
export interface GiftCard { id: string; amount: number; status: "inactive" | "active" | "redeemed" }
export interface Parcel { id: string; depot: string; status: "dispatched" | "in-transit" | "delivered" }

export const TERMINAL_BOOKING_STATES: readonly string[] = ["expired", "cancelled"];
export const TERMINAL_INVOICE_STATES: readonly string[] = ["paid", "void"];
export const TERMINAL_PAYOUT_STATES: readonly string[] = ["settled"];
export const TERMINAL_AUCTION_STATES: readonly string[] = ["closed"];
export const TERMINAL_DISPUTE_STATES: readonly string[] = ["resolved"];
export const TERMINAL_VERIFICATION_STATES: readonly string[] = ["approved", "expired"];
export const TERMINAL_GIFT_CARD_STATES: readonly string[] = ["redeemed"];
export const TERMINAL_PARCEL_STATES: readonly string[] = ["delivered"];

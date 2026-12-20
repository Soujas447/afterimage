export type OrderStatus = "pending" | "paid" | "shipped" | "delivered" | "cancelled";
export type PaymentStatus = "captured" | "refunded";
export type RefundStatus = "requested" | "completed";
export type ShipmentStatus = "booked" | "delivered";
export type SubscriptionStatus = "active" | "cancelled";

export const TERMINAL_ORDER_STATES: readonly OrderStatus[] = ["delivered", "cancelled"];
export const TERMINAL_REFUND_STATES: readonly RefundStatus[] = ["completed"];

export type Order = {
  id: string;
  customerId: string;
  amount: number;
  status: OrderStatus;
};

export type Payment = {
  id: string;
  orderId: string;
  amount: number;
  status: PaymentStatus;
};

export type Refund = {
  id: string;
  orderId: string;
  amount: number;
  status: RefundStatus;
};

export type Shipment = {
  id: string;
  orderId: string;
  carrierRef: string;
  status: ShipmentStatus;
};

export type Subscription = {
  id: string;
  customerId: string;
  plan: string;
  renewals: number;
  status: SubscriptionStatus;
};

export function shipmentIdFor(orderId: string): string {
  return `shp-${orderId}`;
}

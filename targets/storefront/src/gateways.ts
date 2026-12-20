export type GatewayKind = "payment.charge" | "payment.refund" | "courier.book" | "mail.send";

export type GatewayCall = {
  readonly kind: GatewayKind;
  readonly key: string;
  readonly detail: string;
};

export interface PaymentGateway {
  charge(orderId: string, amount: number): void;
  refund(orderId: string, amount: number): void;
}

export interface CourierGateway {
  /** Returns the carrier reference. */
  book(orderId: string): string;
}

export interface MailGateway {
  send(key: string, template: string): void;
}

export interface Gateways {
  readonly payments: PaymentGateway;
  readonly courier: CourierGateway;
  readonly mail: MailGateway;
  /** Every call made so far, oldest first. */
  readonly calls: readonly GatewayCall[];
}

export function createGateways(): Gateways {
  const calls: GatewayCall[] = [];
  let bookings = 0;

  function record(kind: GatewayKind, key: string, detail: string): void {
    calls.push({ kind, key, detail });
  }

  return {
    calls,
    payments: {
      charge: (orderId, amount) => record("payment.charge", orderId, `amount=${amount}`),
      refund: (orderId, amount) => record("payment.refund", orderId, `amount=${amount}`),
    },
    courier: {
      book: (orderId) => {
        bookings += 1;
        const carrierRef = `trk-${bookings}`;
        record("courier.book", orderId, carrierRef);
        return carrierRef;
      },
    },
    mail: {
      send: (key, template) => record("mail.send", key, template),
    },
  };
}

export interface OutsideCall {
  readonly kind: string;
  readonly key: string;
}

export interface BankGateway { transfer(payoutId: string, amount: number): void }
export interface CardGateway {
  charge(key: string, amount: number): void;
  refund(key: string, amount: number): void;
}
export interface CarrierGateway { buyLabel(returnId: string): void }
export interface VoucherGateway { issue(rewardId: string): void }
export interface MailGateway { send(key: string): void }

export interface Gateways {
  readonly bank: BankGateway;
  readonly card: CardGateway;
  readonly carrier: CarrierGateway;
  readonly voucher: VoucherGateway;
  readonly mail: MailGateway;
}

/** Gateways that only report their calls. `onCall` runs after the outside world has acted. */
export function createGateways(onCall: (call: OutsideCall) => void): Gateways {
  const calling = (kind: string) => (key: string): void => onCall({ kind, key });
  return {
    bank: { transfer: calling("bank.transfer") },
    card: { charge: calling("card.charge"), refund: calling("card.refund") },
    carrier: { buyLabel: calling("carrier.buyLabel") },
    voucher: { issue: calling("voucher.issue") },
    mail: { send: calling("mail.send") },
  };
}

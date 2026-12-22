import type { Market } from "../app.ts";
import { TERMINAL_GIFT_CARD_STATES } from "../domain.ts";

export function registerGiftCards({ bus, store }: Market): void {
  bus.on("gift-card.purchased", ({ payload }) => {
    if (store.giftCards.get(payload.giftCardId)) return;
    store.giftCards.save({ id: payload.giftCardId, amount: payload.amount, status: "inactive" });
  });

  bus.on("gift-card.activated", ({ payload }) => {
    const giftCard = store.giftCards.get(payload.giftCardId);
    if (!giftCard || giftCard.status === "active" || TERMINAL_GIFT_CARD_STATES.includes(giftCard.status)) return;
    giftCard.status = "active";
    store.giftCards.save(giftCard);
  });

  bus.on("gift-card.redeemed", ({ payload }) => {
    const giftCard = store.giftCards.get(payload.giftCardId);
    if (!giftCard || TERMINAL_GIFT_CARD_STATES.includes(giftCard.status)) return;
    giftCard.status = "redeemed";
    store.giftCards.save(giftCard);
  });
}

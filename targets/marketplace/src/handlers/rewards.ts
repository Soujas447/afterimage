import type { Market } from "../app.ts";

export function registerRewards({ bus, store, gateways }: Market): void {
  bus.on("purchase.completed", ({ payload }) => {
    const account = store.accounts.get(payload.accountId) ?? { id: payload.accountId, points: 0, status: "active" };
    account.points += payload.points;
    store.accounts.save(account);
  });

  bus.on("reward.unlocked", (event) => {
    const { payload } = event;
    if (!store.accounts.get(payload.accountId) || store.handled.has(event.id)) return;
    store.handled.add(event.id);
    gateways.voucher.issue(payload.rewardId);
  });
}

import type { Market } from "../app.ts";

export function registerRewards({ bus, store, gateways }: Market): void {
  bus.on("purchase.completed", ({ payload }) => {
    const account = store.accounts.get(payload.accountId) ?? { id: payload.accountId, points: 0, status: "active" };
    account.points += payload.points;
    store.accounts.save(account);
  });

  bus.on("reward.unlocked", ({ payload }) => {
    if (!store.accounts.get(payload.accountId) || store.handled.has(`voucher.issue:${payload.rewardId}`)) return;
    store.handled.add(`voucher.issue:${payload.rewardId}`);
    gateways.voucher.issue(payload.rewardId);
  });
}

import type { Deps } from "../deps.ts";

export function registerSubscriptionHandlers({ bus, store, gateways }: Deps): void {
  bus.on("subscription.started", (event) => {
    if (store.hasProcessed(event.id)) return;
    const { subscriptionId, customerId, plan } = event.payload;
    store.subscriptions.save({
      id: subscriptionId,
      customerId,
      plan,
      renewals: 0,
      status: "active",
    });
    gateways.mail.send(subscriptionId, "subscription-welcome");
    store.markProcessed(event.id);
  });

  bus.on("subscription.renewed", (event) => {
    const subscription = store.subscriptions.get(event.payload.subscriptionId);
    if (!subscription) return;
    subscription.status = "active";
    subscription.renewals += 1;
    store.subscriptions.save(subscription);
    gateways.mail.send(subscription.id, "renewal-receipt");
  });

  bus.on("subscription.cancelled", (event) => {
    const subscription = store.subscriptions.get(event.payload.subscriptionId);
    if (!subscription || subscription.status === "cancelled") return;
    subscription.status = "cancelled";
    store.subscriptions.save(subscription);
    gateways.mail.send(subscription.id, "subscription-cancelled");
  });
}

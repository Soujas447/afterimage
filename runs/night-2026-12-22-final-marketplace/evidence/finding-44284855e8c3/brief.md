# Repair task

A deterministic lab found a defect in the system under `targets/marketplace`.

## The invariant
Once an auction reaches "closed" it never changes state. (`terminal-state:auction:closed`)

## The smallest history that shows it (scenario `auction-sold`)
If events arrive in the legal order auction.opened, bid.placed, auction.closed, bid.placed, sale.created, an invariant may break or the final state may match no valid ordering.

| # | event | event id | delivery | result | changes |
|---|---|---|---|---|---|
| 0 | auction.opened | auction-sold-0 | nominal #1 | acknowledged | auction a-1: (new) -> open |
| 1 | bid.placed | auction-sold-1 | nominal #1 | acknowledged | auction a-1: open -> bidding |
| 2 | auction.closed | auction-sold-3 | nominal #1 | acknowledged | auction a-1: bidding -> closed |
| 3 | bid.placed | auction-sold-2 | nominal #1 | acknowledged | auction a-1: closed -> bidding |
| 4 | sale.created | auction-sold-3:sale.created | nominal #1 | acknowledged | card.charge(a-1) |

What broke:
- auction a-1 left terminal state closed for bidding on event auction-sold-2

## Where to look first
- `src/domain.ts:15-15`

```ts
export const TERMINAL_AUCTION_STATES: readonly string[] = ["closed"];
```

- `src/handlers/auctions.ts:22-22`

```ts
    if (!auction || TERMINAL_AUCTION_STATES.includes(auction.status)) return;
```

- `src/handlers/auctions.ts:11-18`

```ts
  bus.on("bid.placed", ({ payload }) => {
    const auction = store.auctions.get(payload.auctionId);
    if (!auction || payload.amount <= auction.highest) return;
    auction.highest = payload.amount;
    auction.leader = payload.bidder;
    auction.status = "bidding";
    store.auctions.save(auction);
  });
```

- `src/handlers/auctions.ts:6-9`

```ts
  bus.on("auction.opened", ({ payload }) => {
    if (store.auctions.get(payload.auctionId)) return;
    store.auctions.save({ id: payload.auctionId, highest: payload.reserve, leader: "house", status: "open" });
  });
```

- `src/handlers/auctions.ts:20-26`

```ts
  bus.on("auction.closed", (event) => {
    const auction = store.auctions.get(event.payload.auctionId);
    if (!auction || TERMINAL_AUCTION_STATES.includes(auction.status)) return;
    auction.status = "closed";
    store.auctions.save(auction);
    bus.publish("sale.created", { auctionId: auction.id, bidder: auction.leader, amount: auction.highest }, event);
  });
```

- `src/handlers/auctions.ts:28-32`

```ts
  bus.on("sale.created", (event) => {
    if (store.handled.has(event.id)) return;
    gateways.card.charge(event.payload.auctionId, event.payload.amount);
    store.handled.add(event.id);
  });
```

## Constraints
- Make the smallest change that removes the cause. Do not paper over this one history.
- Add a regression test for the cause in a new `*.test.ts` file beside the code, using `node:test`.
- Import the target's test helpers where it has them (look for `src/testing.ts`). Copied test code fails the duplication gate.
- Read the target's `README.md` first. Do not touch any `afterimage.*` file; changes to them are undone.
- Do not edit existing tests.
- Other histories of the same system will be used to judge your change. You are not shown them; a change that fixes only the history above will be rejected.

## Checking your change
From the worktree root, run the tests with `node "--test" "targets/marketplace/**/*.test.ts"` and the type check with `node node_modules/typescript/bin/tsc --noEmit`.
These two commands are all you need. Do not run `npm` or `npx`: they are blocked here, and a command that needs approval ends your session.

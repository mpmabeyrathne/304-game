import { describe, expect, it } from "vitest";
import { createBiddingState, passBid, placeBid } from "./bidding.js";
import { createDeck, SUITS } from "./deck.js";
import { dealInitialCards } from "./game.js";
import { selectTrumpAndCompleteDeal } from "./round.js";

function winningBidState(playerCount: 4 | 6) {
  let state = placeBid(createBiddingState(playerCount), 200);
  for (let i = 0; i < playerCount - 1; i += 1) state = passBid(state);
  return state;
}

describe("304 round setup and trump selection", () => {
  it.each([4, 6] as const)(
    "selects trump before dealing the remaining cards in a %i-player game",
    (playerCount) => {
      const initialDeal = dealInitialCards(playerCount, createDeck());
      const bidding = winningBidState(playerCount);
      const round = selectTrumpAndCompleteDeal(
        initialDeal,
        bidding,
        0,
        "hearts",
      );
      const expectedCards = playerCount === 4 ? 6 : 4;

      expect(round.winningBid).toEqual({ playerIndex: 0, amount: 200 });
      expect(round.trumpSuit).toBe("hearts");
      expect(round.hands).toHaveLength(playerCount);
      expect(round.hands.every((hand) => hand.length === expectedCards)).toBe(true);
      expect(round.hands.flat()).toHaveLength(24);
    },
  );

  it("does not allow trump selection before bidding is complete", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = placeBid(createBiddingState(4), 200);

    expect(() =>
      selectTrumpAndCompleteDeal(initialDeal, bidding, 0, "hearts"),
    ).toThrow(/before bidding is complete/);
  });

  it("only allows the winning bidder to select trump", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(4);

    expect(() =>
      selectTrumpAndCompleteDeal(initialDeal, bidding, 1, "hearts"),
    ).toThrow(/Only the winning bidder/);
  });

  it("rejects mismatched player counts", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(6);

    expect(() =>
      selectTrumpAndCompleteDeal(initialDeal, bidding, 0, "hearts"),
    ).toThrow(/player counts do not match/);
  });

  it("supports each valid suit", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(4);

    for (const suit of SUITS) {
      expect(
        selectTrumpAndCompleteDeal(initialDeal, bidding, 0, suit).trumpSuit,
      ).toBe(suit);
    }
  });
});

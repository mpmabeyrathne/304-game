import { describe, expect, it } from "vitest";
import { createBiddingState, passBid, placeBid } from "./bidding.js";
import { createDeck } from "./deck.js";
import { dealInitialCards } from "./game.js";
import { selectTrumpAndCompleteDeal } from "./round.js";

function winningBidState(playerCount: 4 | 6) {
  let state = placeBid(createBiddingState(playerCount), 200);
  for (let i = 0; i < playerCount - 1; i += 1) state = passBid(state);
  return state;
}

describe("304 round setup and trump selection", () => {
  it.each([4, 6] as const)("reserves the selected indicator in a %i-player game", (playerCount) => {
    const initialDeal = dealInitialCards(playerCount, createDeck());
    const bidding = winningBidState(playerCount);
    const indicator = initialDeal.hands[0]![0]!;
    const round = selectTrumpAndCompleteDeal(initialDeal, bidding, 0, indicator.id);
    const expectedCards = playerCount === 4 ? 6 : 4;

    expect(round.winningBid).toEqual({ playerIndex: 0, amount: 200 });
    expect(round.trumpSuit).toBe(indicator.suit);
    expect(round.trumpIndicator).toEqual({ playerIndex: 0, card: indicator });
    expect(round.hands).toHaveLength(playerCount);
    expect(round.hands[0]).toHaveLength(expectedCards - 1);
    expect(round.hands.slice(1).every((hand) => hand.length === expectedCards)).toBe(true);
    expect(round.hands.flat()).toHaveLength(23);
    expect(round.hands.flat().some((card) => card.id === indicator.id)).toBe(false);
  });

  it("does not allow trump selection before bidding is complete", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = placeBid(createBiddingState(4), 200);
    const indicator = initialDeal.hands[0]![0]!;
    expect(() => selectTrumpAndCompleteDeal(initialDeal, bidding, 0, indicator.id))
      .toThrow(/before bidding is complete/);
  });

  it("only allows the winning bidder to select the indicator", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(4);
    const indicator = initialDeal.hands[0]![0]!;
    expect(() => selectTrumpAndCompleteDeal(initialDeal, bidding, 1, indicator.id))
      .toThrow(/Only the winning bidder/);
  });

  it("rejects mismatched player counts", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(6);
    const indicator = initialDeal.hands[0]![0]!;
    expect(() => selectTrumpAndCompleteDeal(initialDeal, bidding, 0, indicator.id))
      .toThrow(/player counts do not match/);
  });

  it("requires the indicator to come from the bidder's initial hand", () => {
    const initialDeal = dealInitialCards(4, createDeck());
    const bidding = winningBidState(4);
    const otherCard = initialDeal.hands[1]![0]!;
    expect(() => selectTrumpAndCompleteDeal(initialDeal, bidding, 0, otherCard.id))
      .toThrow(/winning bidder's initial hand/);
  });
});

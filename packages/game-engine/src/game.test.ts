import { describe, expect, it } from "vitest";
import { createDeck } from "./deck.js";
import { dealInitialCards, dealRemainingCards } from "./game.js";

describe("304 staged dealing", () => {
  it.each([4, 6] as const)("deals the initial cards for %i players", (playerCount) => {
    const deck = createDeck();
    const deal = dealInitialCards(playerCount, deck);
    const expectedCards = playerCount === 4 ? 3 : 2;

    expect(deal.hands).toHaveLength(playerCount);
    expect(deal.hands.every((hand) => hand.length === expectedCards)).toBe(true);
    expect(deal.remainingDeck).toHaveLength(24 - playerCount * expectedCards);

    for (let player = 0; player < playerCount; player += 1) {
      const expectedHand = Array.from(
        { length: expectedCards },
        (_, round) => deck[round * playerCount + player]!,
      );
      expect(deal.hands[player]).toEqual(expectedHand);
    }
  });

  it.each([4, 6] as const)("completes the deal for %i players", (playerCount) => {
    const deal = dealInitialCards(playerCount, createDeck());
    const hands = dealRemainingCards(deal);
    const expectedCardsPerPlayer = playerCount === 4 ? 6 : 4;

    expect(hands).toHaveLength(playerCount);
    expect(hands.every((hand) => hand.length === expectedCardsPerPlayer)).toBe(true);
    expect(hands.flat()).toHaveLength(24);
    expect(new Set(hands.flat().map((card) => card.id)).size).toBe(24);
  });

  it("does not mutate the initial deal when completing it", () => {
    const deal = dealInitialCards(4, createDeck());
    const originalHands = deal.hands.map((hand) => [...hand]);
    const originalRemaining = [...deal.remainingDeck];

    dealRemainingCards(deal);

    expect(deal.hands).toEqual(originalHands);
    expect(deal.remainingDeck).toEqual(originalRemaining);
  });

  it("rejects unsupported player counts", () => {
    expect(() => dealInitialCards(5 as unknown as 4, createDeck())).toThrow(/4 or 6/);
  });

  it("rejects a deck with duplicate cards", () => {
    const deck = createDeck();
    deck[1] = deck[0]!;
    expect(() => dealInitialCards(4, deck)).toThrow(/24 unique cards/);
  });
});

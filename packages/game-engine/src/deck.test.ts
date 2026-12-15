import { describe, expect, it } from "vitest";
import {
  CARD_POINTS,
  RANKS,
  RANK_STRENGTH,
  SUITS,
  compareSameSuitCards,
  createDeck,
  getCardPoints,
  shuffleDeck,
} from "./deck.js";

describe("304 card deck", () => {
  it("creates exactly 24 unique cards", () => {
    const deck = createDeck();

    expect(deck).toHaveLength(24);
    expect(new Set(deck.map((card) => card.id)).size).toBe(24);
  });

  it("contains six allowed ranks in each suit", () => {
    const deck = createDeck();

    for (const suit of SUITS) {
      const suitCards = deck.filter((card) => card.suit === suit);

      expect(suitCards).toHaveLength(6);
      expect(suitCards.map((card) => card.rank)).toEqual([...RANKS]);
      expect(suitCards.some((card) => card.rank === "7")).toBe(false);
      expect(suitCards.some((card) => card.rank === "8")).toBe(false);
    }
  });

  it("has 304 total points", () => {
    const total = createDeck().reduce(
      (sum, card) => sum + getCardPoints(card),
      0,
    );

    expect(total).toBe(304);
  });

  it("keeps points separate from card strength", () => {
    expect(CARD_POINTS.J).toBe(30);
    expect(CARD_POINTS["9"]).toBe(20);
    expect(RANK_STRENGTH.J).toBeGreaterThan(RANK_STRENGTH["9"]);
    expect(RANK_STRENGTH.A).toBeGreaterThan(RANK_STRENGTH["10"]);
  });

  it("compares cards by strength, not points", () => {
    expect(
      compareSameSuitCards(
        { rank: "J" },
        { rank: "9" },
      ),
    ).toBeGreaterThan(0);

    expect(
      compareSameSuitCards(
        { rank: "Q" },
        { rank: "K" },
      ),
    ).toBeLessThan(0);
  });

  it("shuffles without changing the original deck or losing cards", () => {
    const deck = createDeck();
    const originalIds = deck.map((card) => card.id);
    const shuffled = shuffleDeck(deck, () => 0.5);

    expect(deck.map((card) => card.id)).toEqual(originalIds);
    expect(shuffled).toHaveLength(24);
    expect(new Set(shuffled.map((card) => card.id)).size).toBe(24);
  });

  it("rejects an invalid random value", () => {
    expect(() => shuffleDeck(createDeck(), () => 1)).toThrow(RangeError);
  });
});

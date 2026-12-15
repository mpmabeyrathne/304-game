export const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;

export type Suit = (typeof SUITS)[number];

export const RANKS = ["J", "9", "A", "10", "K", "Q"] as const;

export type Rank = (typeof RANKS)[number];

export interface Card {
  readonly id: `${Suit}-${Rank}`;
  readonly suit: Suit;
  readonly rank: Rank;
}

/**
 * Points awarded when this card is captured.
 * Card strength is defined separately in RANK_STRENGTH.
 */
export const CARD_POINTS: Readonly<Record<Rank, number>> = {
  J: 30,
  "9": 20,
  A: 11,
  "10": 10,
  K: 3,
  Q: 2,
};

/** Higher number means a stronger card within its suit. */
export const RANK_STRENGTH: Readonly<Record<Rank, number>> = {
  J: 6,
  "9": 5,
  A: 4,
  "10": 3,
  K: 2,
  Q: 1,
};

/** Creates a fresh, ordered 24-card deck. */
export function createDeck(): Card[] {
  return SUITS.flatMap((suit) =>
    RANKS.map((rank) => ({
      id: `${suit}-${rank}` as const,
      suit,
      rank,
    })),
  );
}

/**
 * Returns a shuffled copy using the Fisher–Yates algorithm.
 * The optional random function makes the shuffle deterministic in tests.
 * The input deck is never mutated.
 */
export function shuffleDeck(
  deck: readonly Card[] = createDeck(),
  random: () => number = Math.random,
): Card[] {
  const shuffled = [...deck];

  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const value = random();

    if (value < 0 || value >= 1) {
      throw new RangeError("Random function must return a value in [0, 1).");
    }

    const j = Math.floor(value * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }

  return shuffled;
}

/** Returns the points carried by a card. */
export function getCardPoints(card: Pick<Card, "rank">): number {
  return CARD_POINTS[card.rank];
}

/** Compares two cards of the same suit. Positive means the first is stronger. */
export function compareSameSuitCards(
  first: Pick<Card, "rank">,
  second: Pick<Card, "rank">,
): number {
  return RANK_STRENGTH[first.rank] - RANK_STRENGTH[second.rank];
}

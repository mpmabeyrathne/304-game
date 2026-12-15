import { createDeck, shuffleDeck, type Card } from "./deck.js";

export type PlayerCount = 4 | 6;

export interface InitialDeal {
  readonly playerCount: PlayerCount;
  readonly hands: Card[][];
  readonly remainingDeck: Card[];
  readonly cardsPerPlayer: number;
}

function validateDeck(deck: readonly Card[]): void {
  if (deck.length !== 24 || new Set(deck.map((card) => card.id)).size !== 24) {
    throw new Error("A 304 game requires exactly 24 unique cards.");
  }
}

function validatePlayerCount(playerCount: number): asserts playerCount is PlayerCount {
  if (playerCount !== 4 && playerCount !== 6) {
    throw new RangeError("A 304 game must have 4 or 6 players.");
  }
}

/**
 * Deals the first part of a hand before bidding.
 * Cards are dealt one at a time in player order, starting with player 0.
 */
export function dealInitialCards(
  playerCount: PlayerCount,
  deck: readonly Card[] = shuffleDeck(createDeck()),
): InitialDeal {
  validatePlayerCount(playerCount);
  validateDeck(deck);

  const cardsPerPlayer = playerCount === 4 ? 3 : 2;
  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  let cardIndex = 0;

  for (let round = 0; round < cardsPerPlayer; round += 1) {
    for (let player = 0; player < playerCount; player += 1) {
      hands[player]!.push(deck[cardIndex++]!);
    }
  }

  return {
    playerCount,
    hands,
    remainingDeck: deck.slice(cardIndex),
    cardsPerPlayer,
  };
}

/**
 * Completes the deal after bidding.
 * 4-player games finish with six cards per player; 6-player games finish with four.
 * The supplied initial deal is not mutated.
 */
export function dealRemainingCards(initialDeal: InitialDeal): Card[][] {
  const { playerCount, cardsPerPlayer } = initialDeal;
  validatePlayerCount(playerCount);

  if (cardsPerPlayer !== (playerCount === 4 ? 3 : 2)) {
    throw new Error("Initial deal does not match the selected player count.");
  }
  if (
    initialDeal.hands.length !== playerCount ||
    initialDeal.hands.some((hand) => hand.length !== cardsPerPlayer) ||
    initialDeal.remainingDeck.length !== 24 - playerCount * cardsPerPlayer
  ) {
    throw new Error("Initial deal is incomplete or invalid.");
  }

  const finalCardsPerPlayer = playerCount === 4 ? 6 : 4;
  const additionalCardsPerPlayer = finalCardsPerPlayer - cardsPerPlayer;
  const hands = initialDeal.hands.map((hand) => [...hand]);
  let cardIndex = 0;

  for (let round = 0; round < additionalCardsPerPlayer; round += 1) {
    for (let player = 0; player < playerCount; player += 1) {
      hands[player]!.push(initialDeal.remainingDeck[cardIndex++]!);
    }
  }

  return hands;
}

export {
  CARD_POINTS,
  RANKS,
  RANK_STRENGTH,
  SUITS,
  compareSameSuitCards,
  createDeck,
  getCardPoints,
  shuffleDeck,
} from "./deck.js";

export type { Card, Rank, Suit } from "./deck.js";

export { dealInitialCards, dealRemainingCards } from "./game.js";
export type { InitialDeal, PlayerCount } from "./game.js";

import type { BiddingState } from "./bidding.js";
import { getWinningBid } from "./bidding.js";
import { SUITS, type Suit } from "./deck.js";
import { dealRemainingCards, type InitialDeal } from "./game.js";

export interface CompletedRound {
  readonly playerCount: 4 | 6;
  readonly winningBid: {
    readonly playerIndex: number;
    readonly amount: number;
  };
  /** Keep this server-side until the game rules say it can be revealed. */
  readonly trumpSuit: Suit;
  readonly hands: ReturnType<typeof dealRemainingCards>;
}

/**
 * The winning bidder selects trump after bidding ends and before the remaining
 * cards are dealt. The selected suit should remain private in the server state
 * until the game's reveal action.
 */
export function selectTrumpAndCompleteDeal(
  initialDeal: InitialDeal,
  biddingState: BiddingState,
  selectingPlayerIndex: number,
  trumpSuit: Suit,
): CompletedRound {
  const winningBid = getWinningBid(biddingState);

  if (!winningBid) {
    throw new Error("Trump cannot be selected before bidding is complete.");
  }
  if (biddingState.playerCount !== initialDeal.playerCount) {
    throw new Error("Bidding and initial deal player counts do not match.");
  }
  if (selectingPlayerIndex !== winningBid.playerIndex) {
    throw new Error("Only the winning bidder can select the trump suit.");
  }
  if (!SUITS.includes(trumpSuit)) {
    throw new RangeError("Invalid trump suit.");
  }

  // This is deliberately called only after the winning bidder selects trump.
  const hands = dealRemainingCards(initialDeal);

  return {
    playerCount: initialDeal.playerCount,
    winningBid,
    trumpSuit,
    hands,
  };
}

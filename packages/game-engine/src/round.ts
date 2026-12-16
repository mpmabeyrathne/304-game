import type { BiddingState } from "./bidding.js";
import { getWinningBid } from "./bidding.js";
import { SUITS, type Card, type Suit } from "./deck.js";
import { dealRemainingCards, type InitialDeal } from "./game.js";

export interface CompletedRound {
  readonly playerCount: 4 | 6;
  readonly winningBid: {
    readonly playerIndex: number;
    readonly amount: number;
  };
  /** Keep this server-side until trump is revealed. */
  readonly trumpSuit: Suit;
  /** The selected card is reserved, not part of the bidder's playable hand. */
  readonly trumpIndicator: {
    readonly playerIndex: number;
    readonly card: Card;
  };
  readonly hands: ReturnType<typeof dealRemainingCards>;
}

/** The winning bidder reserves one of their initial cards as the trump indicator. */
export function selectTrumpAndCompleteDeal(
  initialDeal: InitialDeal,
  biddingState: BiddingState,
  selectingPlayerIndex: number,
  indicatorCardId: Card["id"],
): CompletedRound {
  const winningBid = getWinningBid(biddingState);

  if (!winningBid) {
    throw new Error("Trump cannot be selected before bidding is complete.");
  }
  if (biddingState.playerCount !== initialDeal.playerCount) {
    throw new Error("Bidding and initial deal player counts do not match.");
  }
  if (selectingPlayerIndex !== winningBid.playerIndex) {
    throw new Error("Only the winning bidder can select the trump indicator.");
  }

  const bidderInitialHand = initialDeal.hands[selectingPlayerIndex];
  const indicatorIndex = bidderInitialHand?.findIndex((card) => card.id === indicatorCardId) ?? -1;
  if (indicatorIndex < 0) {
    throw new Error("The trump indicator must be selected from the winning bidder's initial hand.");
  }
  const indicatorCard = bidderInitialHand![indicatorIndex]!;
  if (!SUITS.includes(indicatorCard.suit)) {
    throw new RangeError("Invalid trump indicator card.");
  }

  // Deal normally, then reserve the chosen card outside the bidder's playable hand.
  const hands = dealRemainingCards(initialDeal).map((hand, index) =>
    index === selectingPlayerIndex
      ? hand.filter((card) => card.id !== indicatorCardId)
      : [...hand],
  );

  return {
    playerCount: initialDeal.playerCount,
    winningBid,
    trumpSuit: indicatorCard.suit,
    trumpIndicator: { playerIndex: selectingPlayerIndex, card: indicatorCard },
    hands,
  };
}

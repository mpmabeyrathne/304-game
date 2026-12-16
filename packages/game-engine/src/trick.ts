import { compareSameSuitCards, type Card, type Suit } from "./deck.js";
import type { PlayerCount } from "./game.js";

export interface PlayedCard {
  readonly playerIndex: number;
  readonly card: Card;
  readonly faceDown: boolean;
}

export interface TrumpIndicator {
  readonly playerIndex: number;
  readonly card: Card;
}

export interface TrickState {
  readonly playerCount: PlayerCount;
  readonly trumpSuit: Suit;
  readonly trumpRevealed: boolean;
  readonly isFirstTrick: boolean;
  readonly trumpIndicator: TrumpIndicator | null;
  readonly leaderPlayerIndex: number;
  readonly leadSuit: Suit | null;
  readonly plays: readonly PlayedCard[];
  readonly hands: readonly (readonly Card[])[];
  readonly status: "active" | "complete";
}

export interface TrickResult {
  readonly winnerPlayerIndex: number;
  readonly winningCard: Card;
  readonly leadSuit: Suit;
  readonly trumpSuit: Suit;
  readonly plays: readonly PlayedCard[];
}

export interface PublicPlayedCard {
  readonly playerIndex: number;
  readonly card: Card | null;
  readonly faceDown: boolean;
}

export interface TrickView {
  readonly playerCount: PlayerCount;
  readonly trumpSuit: Suit | null;
  readonly trumpRevealed: boolean;
  readonly leaderPlayerIndex: number;
  readonly leadSuit: Suit | null;
  readonly plays: readonly PublicPlayedCard[];
  readonly status: "active" | "complete";
  readonly currentPlayerIndex: number | null;
}

export function createTrickState(
  playerCount: PlayerCount,
  hands: readonly (readonly Card[])[],
  trumpSuit: Suit,
  leaderPlayerIndex: number,
  trumpIndicator: TrumpIndicator | null = null,
  trumpRevealed = false,
  isFirstTrick = true,
): TrickState {
  if (playerCount !== 4 && playerCount !== 6) {
    throw new RangeError("A 304 game must have 4 or 6 players.");
  }
  if (hands.length !== playerCount) {
    throw new Error("The number of hands must match the player count.");
  }
  if (trumpIndicator) {
    if (trumpIndicator.playerIndex < 0 || trumpIndicator.playerIndex >= playerCount) {
      throw new RangeError("Trump indicator owner is out of range.");
    }
    if (trumpIndicator.card.suit !== trumpSuit) {
      throw new Error("Trump indicator suit must match the selected trump suit.");
    }
    if (trumpRevealed) {
      throw new Error("A reserved trump indicator cannot remain after trump is revealed.");
    }
    const ordinaryHandSizes = hands
      .filter((_, index) => index !== trumpIndicator.playerIndex)
      .map((hand) => hand.length);
    const commonHandSize = ordinaryHandSizes[0];
    if (
      commonHandSize === undefined ||
      ordinaryHandSizes.some((size) => size !== commonHandSize) ||
      hands[trumpIndicator.playerIndex]!.length !== commonHandSize - 1
    ) {
      throw new Error("The indicator owner must have exactly one fewer playable card than the other players.");
    }
    if (hands.some((hand) => hand.some((card) => card.id === trumpIndicator.card.id))) {
      throw new Error("The reserved trump indicator cannot also be in a player's hand.");
    }
  } else {
    const handSize = hands[0]?.length;
    if (handSize === undefined || hands.some((hand) => hand.length !== handSize)) {
      throw new Error("Every player must have the same number of playable cards.");
    }
  }
  if (!Number.isInteger(leaderPlayerIndex) || leaderPlayerIndex < 0 || leaderPlayerIndex >= playerCount) {
    throw new RangeError("Leader player index is out of range.");
  }

  return {
    playerCount,
    trumpSuit,
    trumpRevealed,
    isFirstTrick,
    trumpIndicator,
    leaderPlayerIndex,
    leadSuit: null,
    plays: [],
    hands: hands.map((hand) => [...hand]),
    status: "active",
  };
}

/** Never serialize TrickState directly to players. */
export function getTrickView(state: TrickState, viewerPlayerIndex: number): TrickView {
  if (!Number.isInteger(viewerPlayerIndex) || viewerPlayerIndex < 0 || viewerPlayerIndex >= state.playerCount) {
    throw new RangeError("Viewer player index is out of range.");
  }

  return {
    playerCount: state.playerCount,
    trumpSuit: state.trumpRevealed ? state.trumpSuit : null,
    trumpRevealed: state.trumpRevealed,
    leaderPlayerIndex: state.leaderPlayerIndex,
    leadSuit: state.leadSuit,
    plays: state.plays.map((play) => {
      const hiddenFromViewer = play.faceDown && !state.trumpRevealed &&
        play.playerIndex !== viewerPlayerIndex;
      return {
        playerIndex: play.playerIndex,
        card: hiddenFromViewer ? null : play.card,
        faceDown: hiddenFromViewer,
      };
    }),
    status: state.status,
    currentPlayerIndex: state.status === "active"
      ? (state.leaderPlayerIndex + state.plays.length) % state.playerCount
      : null,
  };
}

function currentPlayer(state: TrickState): number {
  return (state.leaderPlayerIndex + state.plays.length) % state.playerCount;
}

/**
 * While trump is closed, the bidder must use the reserved indicator to cut.
 * A trump lead is not a reveal. Trump is revealed only when a trump is used to cut
 * a different led suit, or when the reserved indicator is played.
 */
export function playCard(state: TrickState, playerIndex: number, cardId: Card["id"]): TrickState {
  if (state.status !== "active") throw new Error("This trick is already complete.");
  if (playerIndex !== currentPlayer(state)) throw new Error("It is not this player's turn.");

  const hand = state.hands[playerIndex]!;
  const isIndicator = state.trumpIndicator?.playerIndex === playerIndex &&
    state.trumpIndicator.card.id === cardId;
  const cardIndex = hand.findIndex((held) => held.id === cardId);
  if (cardIndex < 0 && !isIndicator) {
    throw new Error("The selected card is not in this player's hand.");
  }

  const card = isIndicator ? state.trumpIndicator!.card : hand[cardIndex]!;
  const canFollowSuit = state.leadSuit !== null && hand.some((held) => held.suit === state.leadSuit);
  const isOffSuit = state.leadSuit !== null && card.suit !== state.leadSuit;

  if (canFollowSuit && isOffSuit) {
    throw new Error("A player must follow the led suit when possible.");
  }
  if (isIndicator) {
    const hasNonTrumpCard = hand.some((held) => held.suit !== state.trumpSuit);
    const cannotFollow = state.leadSuit !== null && !canFollowSuit;
    const forcedLead = state.leadSuit === null && !hasNonTrumpCard;
    if (state.trumpRevealed || (!cannotFollow && !forcedLead)) {
      throw new Error("The trump indicator can only be used when the bidder cannot follow suit or has no non-trump lead.");
    }
  }
  if (!state.trumpRevealed &&
      state.trumpIndicator?.playerIndex === playerIndex &&
      !isIndicator && card.suit === state.trumpSuit) {
    const isCutting = state.leadSuit !== null && state.leadSuit !== state.trumpSuit;
    const isFirstTrickTrumpLead = state.isFirstTrick && state.leadSuit === null;
    const forcedTrumpLead = isFirstTrickTrumpLead &&
      !hand.some((held) => held.suit !== state.trumpSuit);
    const followingTrump = state.leadSuit === state.trumpSuit && canFollowSuit;
    if (isCutting || (isFirstTrickTrumpLead && !forcedTrumpLead && !followingTrump)) {
      throw new Error("The winning bidder must use the trump indicator to cut before trump is revealed.");
    }
  }

  const faceDown = !state.trumpRevealed && isOffSuit;
  const revealsTrump = isIndicator || (
    card.suit === state.trumpSuit &&
    state.leadSuit !== null &&
    state.leadSuit !== state.trumpSuit
  );
  const trumpRevealed = state.trumpRevealed || revealsTrump;
  const plays = [...state.plays, { playerIndex, card, faceDown }];

  let hands = state.hands.map((playerHand, index) =>
    index === playerIndex && !isIndicator
      ? playerHand.filter((_, indexInHand) => indexInHand !== cardIndex)
      : [...playerHand],
  );

  let trumpIndicator = state.trumpIndicator;
  if (isIndicator) {
    trumpIndicator = null;
  } else if (revealsTrump && trumpIndicator) {
    hands = hands.map((playerHand, index) =>
      index === trumpIndicator!.playerIndex
        ? [...playerHand, trumpIndicator!.card]
        : playerHand,
    );
    trumpIndicator = null;
  }

  return {
    ...state,
    leadSuit: state.leadSuit ?? card.suit,
    trumpRevealed,
    trumpIndicator,
    plays,
    hands,
    status: plays.length === state.playerCount ? "complete" : "active",
  };
}

export function resolveTrick(state: TrickState): TrickResult {
  if (state.status !== "complete" || state.plays.length !== state.playerCount || !state.leadSuit) {
    throw new Error("The trick is not complete.");
  }

  const trumpPlays = state.plays.filter((play) => play.card.suit === state.trumpSuit);
  const eligiblePlays = trumpPlays.length > 0
    ? trumpPlays
    : state.plays.filter((play) => play.card.suit === state.leadSuit);

  let winningPlay = eligiblePlays[0]!;
  for (const play of eligiblePlays.slice(1)) {
    if (compareSameSuitCards(play.card, winningPlay.card) > 0) winningPlay = play;
  }

  return {
    winnerPlayerIndex: winningPlay.playerIndex,
    winningCard: winningPlay.card,
    leadSuit: state.leadSuit,
    trumpSuit: state.trumpSuit,
    plays: state.plays,
  };
}

import { compareSameSuitCards, type Card, type Suit } from "./deck.js";
import type { PlayerCount } from "./game.js";

export interface PlayedCard {
  readonly playerIndex: number;
  readonly card: Card;
  /** The card identity is private to the server while this flag is true. */
  readonly faceDown: boolean;
}

export interface TrickState {
  readonly playerCount: PlayerCount;
  readonly trumpSuit: Suit;
  readonly trumpRevealed: boolean;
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
  /** All cards played in this trick, retained for round scoring. */
  readonly plays: readonly PlayedCard[];
}

export interface PublicPlayedCard {
  readonly playerIndex: number;
  /** Null means the card identity must not be sent to this viewer. */
  readonly card: Card | null;
  readonly faceDown: boolean;
}

export interface TrickView {
  readonly playerCount: PlayerCount;
  /** Trump suit stays private until a trump card exposes it. */
  readonly trumpSuit: Suit | null;
  readonly trumpRevealed: boolean;
  readonly leaderPlayerIndex: number;
  readonly leadSuit: Suit | null;
  readonly plays: readonly PublicPlayedCard[];
  readonly status: "active" | "complete";
  readonly currentPlayerIndex: number | null;
}

/** Starts a trick. The leader is normally the dealer's right for trick one,
 * then the previous trick's winner for later tricks. */
export function createTrickState(
  playerCount: PlayerCount,
  hands: readonly (readonly Card[])[],
  trumpSuit: Suit,
  leaderPlayerIndex: number,
): TrickState {
  if (playerCount !== 4 && playerCount !== 6) {
    throw new RangeError("A 304 game must have 4 or 6 players.");
  }
  if (hands.length !== playerCount) {
    throw new Error("The number of hands must match the player count.");
  }
  const expectedCards = playerCount === 4 ? 6 : 4;
  if (hands.some((hand) => hand.length !== expectedCards)) {
    throw new Error("Every player must have their complete hand before play starts.");
  }
  if (!Number.isInteger(leaderPlayerIndex) ||
      leaderPlayerIndex < 0 ||
      leaderPlayerIndex >= playerCount) {
    throw new RangeError("Leader player index is out of range.");
  }

  return {
    playerCount,
    trumpSuit,
    trumpRevealed: false,
    leaderPlayerIndex,
    leadSuit: null,
    plays: [],
    hands: hands.map((hand) => [...hand]),
    status: "active",
  };
}

/** Creates a safe client view. Never serialize TrickState directly to players. */
export function getTrickView(
  state: TrickState,
  viewerPlayerIndex: number,
): TrickView {
  if (!Number.isInteger(viewerPlayerIndex) ||
      viewerPlayerIndex < 0 ||
      viewerPlayerIndex >= state.playerCount) {
    throw new RangeError("Viewer player index is out of range.");
  }

  return {
    playerCount: state.playerCount,
    trumpSuit: state.trumpRevealed ? state.trumpSuit : null,
    trumpRevealed: state.trumpRevealed,
    leaderPlayerIndex: state.leaderPlayerIndex,
    leadSuit: state.leadSuit,
    plays: state.plays.map((play) => {
      // A trump played face-down is the event that exposes trump, so reveal
      // that card. Other face-down cards remain hidden from other players.
      const isRevealingTrump = play.card.suit === state.trumpSuit;
      const hiddenFromViewer = play.faceDown &&
        !isRevealingTrump &&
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
 * Plays a card for the current player.
 * During closed trump, a player who cannot follow suit may play a card
 * face-down. If that card is trump, the trump suit is revealed. Once revealed,
 * subsequent cards are played face-up.
 */
export function playCard(state: TrickState, playerIndex: number, cardId: Card["id"]): TrickState {
  if (state.status !== "active") {
    throw new Error("This trick is already complete.");
  }
  if (playerIndex !== currentPlayer(state)) {
    throw new Error("It is not this player's turn.");
  }

  const hand = state.hands[playerIndex]!;
  const cardIndex = hand.findIndex((card) => card.id === cardId);
  if (cardIndex < 0) {
    throw new Error("The selected card is not in this player's hand.");
  }
  const card = hand[cardIndex]!;

  if (state.leadSuit !== null && hand.some((held) => held.suit === state.leadSuit) &&
      card.suit !== state.leadSuit) {
    throw new Error("A player must follow the led suit when possible.");
  }

  const faceDown = !state.trumpRevealed &&
    state.leadSuit !== null &&
    card.suit !== state.leadSuit;

  const trumpRevealed = state.trumpRevealed || card.suit === state.trumpSuit;
  const plays = [...state.plays, { playerIndex, card, faceDown }];
  const hands = state.hands.map((playerHand, index) =>
    index === playerIndex
      ? playerHand.filter((_, indexInHand) => indexInHand !== cardIndex)
      : [...playerHand],
  );

  return {
    ...state,
    leadSuit: state.leadSuit ?? card.suit,
    trumpRevealed,
    plays,
    hands,
    status: plays.length === state.playerCount ? "complete" : "active",
  };
}

/** Resolves a completed trick: highest trump wins; otherwise highest led suit. */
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
    if (compareSameSuitCards(play.card, winningPlay.card) > 0) {
      winningPlay = play;
    }
  }

  return {
    winnerPlayerIndex: winningPlay.playerIndex,
    winningCard: winningPlay.card,
    leadSuit: state.leadSuit,
    trumpSuit: state.trumpSuit,
    plays: state.plays,
  };
}

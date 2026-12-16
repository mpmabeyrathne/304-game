import {
  createBiddingState,
  passBid,
  placeBid,
  type BiddingState,
} from "./bidding.js";
import { createDeck, shuffleDeck, type Card } from "./deck.js";
import { dealInitialCards, type InitialDeal, type PlayerCount } from "./game.js";
import {
  scoreRound,
  type RoundScore,
  type TeamId,
} from "./score.js";
import {
  selectTrumpAndCompleteDeal,
  type CompletedRound,
} from "./round.js";
import {
  createTrickState,
  playCard,
  resolveTrick,
  type TrickResult,
  type TrickState,
} from "./trick.js";

interface RoundFlowBase {
  readonly playerCount: PlayerCount;
  readonly dealerPlayerIndex: number;
  readonly teamByPlayer: readonly TeamId[];
  readonly initialDeal: InitialDeal;
  readonly bidding: BiddingState;
}

export interface BiddingRoundState extends RoundFlowBase {
  readonly phase: "bidding";
}

export interface RedealRoundState extends RoundFlowBase {
  readonly phase: "redeal";
}

export interface TrumpSelectionRoundState extends RoundFlowBase {
  readonly phase: "trump-selection";
}

export interface PlayingRoundState extends RoundFlowBase {
  readonly phase: "playing";
  readonly round: CompletedRound;
  readonly currentTrick: TrickState;
  readonly completedTricks: readonly TrickResult[];
}

export interface CompletedRoundState extends RoundFlowBase {
  readonly phase: "complete";
  readonly round: CompletedRound;
  readonly completedTricks: readonly TrickResult[];
  readonly score: RoundScore;
}

export type RoundFlowState =
  | BiddingRoundState
  | RedealRoundState
  | TrumpSelectionRoundState
  | PlayingRoundState
  | CompletedRoundState;

function nextPlayer(playerIndex: number, playerCount: number): number {
  return (playerIndex + 1) % playerCount;
}

function validateTeams(playerCount: PlayerCount, teams: readonly TeamId[]): void {
  if (teams.length !== playerCount || teams.some((team) => team !== 0 && team !== 1)) {
    throw new Error("Every player must be assigned to team 0 or team 1.");
  }
  const teamZero = teams.filter((team) => team === 0).length;
  const teamOne = teams.filter((team) => team === 1).length;
  if (teamZero !== playerCount / 2 || teamOne !== playerCount / 2) {
    throw new Error("Both teams must have the same number of players.");
  }
}

/** Starts a fresh round. Bidding and the first trick start to the dealer's right. */
export function createRoundFlow(
  playerCount: PlayerCount,
  dealerPlayerIndex: number,
  teamByPlayer: readonly TeamId[],
  deck: readonly Card[] = shuffleDeck(createDeck()),
): BiddingRoundState {
  if (!Number.isInteger(dealerPlayerIndex) ||
      dealerPlayerIndex < 0 ||
      dealerPlayerIndex >= playerCount) {
    throw new RangeError("Dealer player index is out of range.");
  }
  validateTeams(playerCount, teamByPlayer);

  const initialDeal = dealInitialCards(playerCount, deck);
  return {
    phase: "bidding",
    playerCount,
    dealerPlayerIndex,
    teamByPlayer: [...teamByPlayer],
    initialDeal,
    bidding: createBiddingState(playerCount, nextPlayer(dealerPlayerIndex, playerCount)),
  };
}

/** Places a bid for the current player. */
export function bidInRound(state: BiddingRoundState, amount: number): BiddingRoundState {
  return { ...state, bidding: placeBid(state.bidding, amount) };
}

/** Passes the current player's bid turn and advances to trump selection or redeal. */
export function passInRound(state: BiddingRoundState): BiddingRoundState | TrumpSelectionRoundState | RedealRoundState {
  const bidding = passBid(state.bidding);
  const base = { ...state, bidding };
  if (bidding.status === "redeal") return { ...base, phase: "redeal" };
  if (bidding.status === "complete") return { ...base, phase: "trump-selection" };
  // Passing cannot complete an auction unless the final pass has occurred.
  return { ...base, phase: "bidding" };
}

/** The winning bidder chooses a card, completes the deal, and starts trick one. */
export function chooseRoundTrump(
  state: TrumpSelectionRoundState,
  playerIndex: number,
  indicatorCardId: Card["id"],
): PlayingRoundState {
  const round = selectTrumpAndCompleteDeal(
    state.initialDeal,
    state.bidding,
    playerIndex,
    indicatorCardId,
  );
  const leaderPlayerIndex = nextPlayer(state.dealerPlayerIndex, state.playerCount);
  const currentTrick = createTrickState(
    state.playerCount,
    round.hands,
    round.trumpSuit,
    leaderPlayerIndex,
    round.trumpIndicator,
  );

  return {
    ...state,
    phase: "playing",
    round,
    currentTrick,
    completedTricks: [],
  };
}

/** Plays one card; automatically resolves each trick and scores the round when all tricks finish. */
export function playInRound(
  state: PlayingRoundState,
  playerIndex: number,
  cardId: Card["id"],
): PlayingRoundState | CompletedRoundState {
  const updatedTrick = playCard(state.currentTrick, playerIndex, cardId);
  if (updatedTrick.status !== "complete") {
    return { ...state, currentTrick: updatedTrick };
  }

  const trickResult = resolveTrick(updatedTrick);
  const completedTricks = [...state.completedTricks, trickResult];
  const expectedTricks = 24 / state.playerCount;

  if (completedTricks.length === expectedTricks) {
    const score = scoreRound(
      completedTricks,
      state.teamByPlayer,
      state.round.winningBid.playerIndex,
      state.round.winningBid.amount,
    );
    return {
      phase: "complete",
      playerCount: state.playerCount,
      dealerPlayerIndex: state.dealerPlayerIndex,
      teamByPlayer: state.teamByPlayer,
      initialDeal: state.initialDeal,
      bidding: state.bidding,
      round: state.round,
      completedTricks,
      score,
    };
  }

  const currentTrick = createTrickState(
    state.playerCount,
    updatedTrick.hands,
    state.round.trumpSuit,
    trickResult.winnerPlayerIndex,
    updatedTrick.trumpIndicator,
    updatedTrick.trumpRevealed,
    false,
  );

  return { ...state, currentTrick, completedTricks };
}

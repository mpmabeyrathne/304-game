export type BiddingStatus = "active" | "complete" | "redeal";

export interface Bid {
  readonly playerIndex: number;
  readonly amount: number;
}

export interface BiddingState {
  readonly playerCount: 4 | 6;
  readonly currentPlayerIndex: number;
  readonly highestBid: Bid | null;
  readonly consecutivePasses: number;
  readonly status: BiddingStatus;
}

const MINIMUM_BID = 200;
const MAXIMUM_BID = 304;
const BID_INCREMENT = 10;

function assertActive(state: BiddingState): void {
  if (state.status !== "active") {
    throw new Error("Bidding is not active.");
  }
}

function nextPlayer(playerIndex: number, playerCount: number): number {
  return (playerIndex + 1) % playerCount;
}

/** Creates a fresh bidding round. Player indexes are zero-based. */
export function createBiddingState(
  playerCount: 4 | 6,
  startingPlayerIndex = 0,
): BiddingState {
  if (playerCount !== 4 && playerCount !== 6) {
    throw new RangeError("A 304 game must have 4 or 6 players.");
  }
  if (!Number.isInteger(startingPlayerIndex) ||
      startingPlayerIndex < 0 ||
      startingPlayerIndex >= playerCount) {
    throw new RangeError("Starting player index is out of range.");
  }

  return {
    playerCount,
    currentPlayerIndex: startingPlayerIndex,
    highestBid: null,
    consecutivePasses: 0,
    status: "active",
  };
}

/**
 * Places a bid for the current player.
 * Bids increase by at least 10; 304 is also allowed as the final cap.
 * A player who previously passed may bid again when their turn comes around.
 */
export function placeBid(state: BiddingState, amount: number): BiddingState {
  assertActive(state);

  if (!Number.isInteger(amount) ||
      amount < MINIMUM_BID ||
      amount > MAXIMUM_BID ||
      (amount !== MAXIMUM_BID && (amount - MINIMUM_BID) % BID_INCREMENT !== 0)) {
    throw new RangeError("Bid must be 200–304 in increments of 10 (304 is allowed).");
  }

  if (state.highestBid && amount !== MAXIMUM_BID && amount < state.highestBid.amount + BID_INCREMENT) {
    throw new RangeError("A bid must be at least 10 higher than the current highest bid.");
  }

  return {
    ...state,
    currentPlayerIndex: nextPlayer(state.currentPlayerIndex, state.playerCount),
    highestBid: { playerIndex: state.currentPlayerIndex, amount },
    consecutivePasses: 0,
  };
}

/**
 * Passes for the current player. A later turn may still bid.
 * Once a bid exists, all other players passing ends the auction.
 * If every player passes without a bid, the hand must be redealt.
 */
export function passBid(state: BiddingState): BiddingState {
  assertActive(state);

  const consecutivePasses = state.consecutivePasses + 1;
  const allPlayersPassed = state.highestBid === null &&
    consecutivePasses >= state.playerCount;
  const allOtherPlayersPassed = state.highestBid !== null &&
    consecutivePasses >= state.playerCount - 1;

  return {
    ...state,
    currentPlayerIndex: nextPlayer(state.currentPlayerIndex, state.playerCount),
    consecutivePasses,
    status: allPlayersPassed ? "redeal" : allOtherPlayersPassed ? "complete" : "active",
  };
}

/** True when a winning bid has been established and the auction has ended. */
export function isBiddingComplete(state: BiddingState): boolean {
  return state.status === "complete";
}

/** Returns the highest bid, or null when nobody has bid. */
export function getWinningBid(state: BiddingState): Bid | null {
  return state.status === "complete" ? state.highestBid : null;
}

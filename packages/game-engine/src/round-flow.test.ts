import { describe, expect, it } from "vitest";
import { createDeck } from "./deck.js";
import type { CompletedRoundState, PlayingRoundState } from "./round-flow.js";
import {
  bidInRound,
  chooseRoundTrump,
  createRoundFlow,
  passInRound,
  playInRound,
} from "./round-flow.js";

function finishBidding(playerCount: 4 | 6) {
  let state = createRoundFlow(
    playerCount,
    0,
    Array.from({ length: playerCount }, (_, index) => (index % 2) as 0 | 1),
    createDeck(),
  );
  state = bidInRound(state, 200);
  for (let i = 0; i < playerCount - 1; i += 1) {
    const next = passInRound(state);
    if (i === playerCount - 2) return next;
    if (next.phase !== "bidding") throw new Error("Bidding ended before all opponents passed.");
    state = next;
  }
  throw new Error("Test bidding did not finish.");
}

describe("complete 304 round flow", () => {
  it.each([4, 6] as const)("starts bidding to the dealer's right in a %i-player game", (playerCount) => {
    const state = createRoundFlow(
      playerCount,
      2,
      Array.from({ length: playerCount }, (_, index) => (index % 2) as 0 | 1),
      createDeck(),
    );
    expect(state.phase).toBe("bidding");
    expect(state.bidding.currentPlayerIndex).toBe(3);
  });

  it("rejects unbalanced team assignments", () => {
    expect(() => createRoundFlow(4, 0, [0, 0, 0, 1])).toThrow(/same number/);
  });

  it.each([4, 6] as const)("moves to redeal when all %i players pass", (playerCount) => {
    let state = createRoundFlow(
      playerCount,
      0,
      Array.from({ length: playerCount }, (_, index) => (index % 2) as 0 | 1),
      createDeck(),
    );
    for (let i = 0; i < playerCount; i += 1) {
      const next = passInRound(state);
      if (i < playerCount - 1) {
        expect(next.phase).toBe("bidding");
        state = next as typeof state;
      } else {
        expect(next.phase).toBe("redeal");
      }
    }
  });

  it.each([4, 6] as const)("completes every trick and scores all 24 cards for %i players", (playerCount) => {
    let bidding = finishBidding(playerCount);
    expect(bidding.phase).toBe("trump-selection");
    if (bidding.phase !== "trump-selection") throw new Error("Expected trump selection.");

    const bidder = bidding.bidding.highestBid!.playerIndex;
    const indicator = bidding.initialDeal.hands[bidder]![0]!;
    let state: PlayingRoundState | CompletedRoundState = chooseRoundTrump(bidding, bidder, indicator.id);

    expect(state.phase).toBe("playing");
    let guard = 0;
    while (guard < 24) {
      if (state.phase !== "playing") break;
      const playingState = state;
      const currentPlayer = playingState.currentTrick.status === "active"
        ? (playingState.currentTrick.leaderPlayerIndex + playingState.currentTrick.plays.length) % playerCount
        : -1;
      const hand = playingState.currentTrick.hands[currentPlayer]!;
      const leadSuit = playingState.currentTrick.leadSuit;
      const followingCard = leadSuit
        ? hand.find((held) => held.suit === leadSuit)
        : undefined;
      const indicator = playingState.currentTrick.trumpIndicator;
      const indicatorCard =
        indicator?.playerIndex === currentPlayer && !playingState.currentTrick.trumpRevealed
          ? indicator.card
          : undefined;
      const cutCard =
        indicatorCard &&
        leadSuit !== null &&
        indicatorCard.suit !== leadSuit &&
        followingCard === undefined
          ? indicatorCard
          : undefined;
      const card = followingCard ??
        cutCard ??
        (indicatorCard
          ? hand.find((held) => held.suit !== playingState.currentTrick.trumpSuit)
          : undefined) ??
        hand[0];
      if (!card) throw new Error("Current player has no legal card for the test scenario.");
      state = playInRound(playingState, currentPlayer, card.id);
      guard += 1;
    }

    expect(state.phase).toBe("complete");
    if (state.phase === "complete") {
      expect(state.completedTricks).toHaveLength(24 / playerCount);
      expect(state.completedTricks.flatMap((trick) => trick.plays)).toHaveLength(24);
      expect(state.score.teamPoints[0] + state.score.teamPoints[1]).toBe(304);
      expect(["success", "failed"]).toContain(state.score.contractStatus);
    }
  });
});

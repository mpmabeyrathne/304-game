import { describe, expect, it } from "vitest";
import { createDeck } from "./deck.js";
import { scoreRound } from "./score.js";
import type { TrickResult } from "./trick.js";

function makeTricks(playerCount: 4 | 6, winnerPlayerIndex = 0): TrickResult[] {
  const deck = createDeck();
  const cardsPerTrick = playerCount;
  const trickCount = 24 / playerCount;

  return Array.from({ length: trickCount }, (_, trickIndex) => {
    const plays = Array.from({ length: cardsPerTrick }, (_, playerIndex) => ({
      playerIndex,
      card: deck[trickIndex * cardsPerTrick + playerIndex]!,
      faceDown: false,
    }));
    return {
      winnerPlayerIndex,
      winningCard: plays[0]!.card,
      leadSuit: plays[0]!.card.suit,
      trumpSuit: "spades" as const,
      plays,
    };
  });
}

describe("304 round scoring", () => {
  it("awards all cards in a trick to the winner's team", () => {
    const result = scoreRound(makeTricks(4), [0, 1, 0, 1], 0, 200);
    expect(result.teamPoints[0]).toBe(304);
    expect(result.teamPoints[1]).toBe(0);
  });

  it("marks the bidder's contract successful when the team reaches the bid", () => {
    const result = scoreRound(makeTricks(4), [0, 1, 0, 1], 0, 304);
    expect(result.contractStatus).toBe("success");
    expect(result.bidderTeamPoints).toBe(304);
  });

  it("marks the bidder's contract failed when the team falls short", () => {
    const result = scoreRound(makeTricks(4, 1), [0, 1, 0, 1], 0, 200);
    expect(result.contractStatus).toBe("failed");
    expect(result.bidderTeamPoints).toBe(0);
    expect(result.opposingTeamPoints).toBe(304);
  });

  it("supports six-player teams", () => {
    const result = scoreRound(makeTricks(6), [0, 1, 0, 1, 0, 1], 2, 250);
    expect(result.teamPoints[0]).toBe(304);
    expect(result.contractStatus).toBe("success");
  });

  it("rejects an incomplete round", () => {
    expect(() => scoreRound(makeTricks(4).slice(0, 5), [0, 1, 0, 1], 0, 200))
      .toThrow(/exactly 6 tricks/);
  });

  it("rejects duplicate cards", () => {
    const tricks = makeTricks(4);
    const duplicate = { ...tricks[1]!, plays: [...tricks[1]!.plays] };
    duplicate.plays[0] = tricks[0]!.plays[0]!;
    tricks[1] = duplicate;
    expect(() => scoreRound(tricks, [0, 1, 0, 1], 0, 200)).toThrow(/more than once/);
  });

  it("rejects an invalid bid", () => {
    expect(() => scoreRound(makeTricks(4), [0, 1, 0, 1], 0, 205))
      .toThrow(/Bid amount/);
  });
}
);

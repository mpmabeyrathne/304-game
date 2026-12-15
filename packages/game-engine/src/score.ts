import { getCardPoints, type Card } from "./deck.js";
import type { PlayerCount } from "./game.js";
import type { TrickResult } from "./trick.js";

export type TeamId = 0 | 1;
export type ContractStatus = "success" | "failed";

export interface RoundScore {
  readonly teamPoints: Readonly<Record<TeamId, number>>;
  readonly bidderTeam: TeamId;
  readonly bidderTeamPoints: number;
  readonly opposingTeamPoints: number;
  readonly bidAmount: number;
  readonly contractStatus: ContractStatus;
}

/**
 * Scores a completed round. Every card in a trick is awarded to the team
 * whose player won that trick. Team assignments are supplied by the caller
 * so seating/partnership rules are not hard-coded here.
 */
export function scoreRound(
  tricks: readonly TrickResult[],
  teamByPlayer: readonly TeamId[],
  bidderPlayerIndex: number,
  bidAmount: number,
): RoundScore {
  const playerCount = teamByPlayer.length as PlayerCount;

  if (playerCount !== 4 && playerCount !== 6) {
    throw new RangeError("A 304 game must have 4 or 6 players.");
  }
  if (teamByPlayer.some((team) => team !== 0 && team !== 1)) {
    throw new Error("Every player must belong to team 0 or team 1.");
  }
  const teamZeroCount = teamByPlayer.filter((team) => team === 0).length;
  const teamOneCount = teamByPlayer.filter((team) => team === 1).length;
  if (teamZeroCount !== playerCount / 2 || teamOneCount !== playerCount / 2) {
    throw new Error("Both teams must have the same number of players.");
  }
  if (!Number.isInteger(bidderPlayerIndex) || bidderPlayerIndex < 0 || bidderPlayerIndex >= playerCount) {
    throw new RangeError("Bidder player index is out of range.");
  }
  if (!Number.isInteger(bidAmount) || bidAmount < 200 || bidAmount > 304 ||
      (bidAmount !== 304 && bidAmount % 10 !== 0)) {
    throw new RangeError("Bid amount must be between 200 and 304 in increments of 10.");
  }

  const expectedTricks = 24 / playerCount;
  if (tricks.length !== expectedTricks) {
    throw new Error(`A completed round must contain exactly ${expectedTricks} tricks.`);
  }

  const teamPoints: Record<TeamId, number> = { 0: 0, 1: 0 };
  const seenCards = new Set<Card["id"]>();

  for (const trick of tricks) {
    if (trick.plays.length !== playerCount) {
      throw new Error("Every completed trick must contain one card from each player.");
    }
    if (!Number.isInteger(trick.winnerPlayerIndex) ||
        trick.winnerPlayerIndex < 0 ||
        trick.winnerPlayerIndex >= playerCount) {
      throw new RangeError("Trick winner player index is out of range.");
    }

    const winningTeam = teamByPlayer[trick.winnerPlayerIndex]!;
    for (const play of trick.plays) {
      if (!Number.isInteger(play.playerIndex) || play.playerIndex < 0 || play.playerIndex >= playerCount) {
        throw new RangeError("Played card player index is out of range.");
      }
      if (seenCards.has(play.card.id)) {
        throw new Error("A card cannot be counted more than once in a round.");
      }
      seenCards.add(play.card.id);
      teamPoints[winningTeam] += getCardPoints(play.card);
    }
  }

  if (seenCards.size !== 24) {
    throw new Error("A completed round must account for all 24 cards.");
  }

  const bidderTeam = teamByPlayer[bidderPlayerIndex]!;
  const bidderTeamPoints = teamPoints[bidderTeam];
  const opposingTeamPoints = teamPoints[bidderTeam === 0 ? 1 : 0];

  return {
    teamPoints,
    bidderTeam,
    bidderTeamPoints,
    opposingTeamPoints,
    bidAmount,
    contractStatus: bidderTeamPoints >= bidAmount ? "success" : "failed",
  };
}

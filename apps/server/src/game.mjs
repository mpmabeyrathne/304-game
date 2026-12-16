import {
  bidInRound,
  chooseRoundTrump,
  createRoundFlow,
  getTrickView,
  passInRound,
  playInRound,
} from "../../../packages/game-engine/dist/index.js";

function playerIndex(room, playerId) {
  const index = room.players.findIndex((player) => player.id === playerId);
  if (index < 0) throw Object.assign(new Error("You are not a member of this room."), { status: 403 });
  return index;
}

function requireHost(room, playerId) {
  if (room.hostPlayerId !== playerId) throw Object.assign(new Error("Only the room host can do this."), { status: 403 });
}

function requireTurn(state, index) {
  let expected;
  if (state.phase === "bidding") expected = state.bidding.currentPlayerIndex;
  else if (state.phase === "trump-selection") expected = state.bidding.highestBid?.playerIndex;
  else if (state.phase === "playing") expected = (state.currentTrick.leaderPlayerIndex + state.currentTrick.plays.length) % state.playerCount;
  else throw Object.assign(new Error("The game is not accepting player actions."), { status: 409 });
  if (expected !== index) throw Object.assign(new Error("It is not your turn."), { status: 409 });
}

export function recordCompletedRound(room, state) {
  if (state.phase !== "complete" || room.recordedRoundNumber === room.roundNumber) return false;
  room.matchScore ??= { 0: 0, 1: 0 };
  room.roundHistory ??= [];
  room.matchScore[0] += state.score.teamPoints[0];
  room.matchScore[1] += state.score.teamPoints[1];
  room.roundHistory.push({
    roundNumber: room.roundNumber,
    teamPoints: { 0: state.score.teamPoints[0], 1: state.score.teamPoints[1] },
    bidderTeam: state.score.bidderTeam,
    bidAmount: state.score.bidAmount,
    contractStatus: state.score.contractStatus,
  });
  room.recordedRoundNumber = room.roundNumber;
  return true;
}

export function startRoomGame(room, playerId) {
  requireHost(room, playerId);
  room.matchScore ??= { 0: 0, 1: 0 };
  room.roundHistory ??= [];
  if (room.players.length !== room.playerCount) throw Object.assign(new Error("All seats must be filled before starting."), { status: 409 });
  if (room.players.some((player) => !player.ready)) throw Object.assign(new Error("Every player must be ready before starting."), { status: 409 });
  if (room.gameState && room.gameState.phase !== "complete" && room.gameState.phase !== "redeal") {
    throw Object.assign(new Error("A game is already in progress."), { status: 409 });
  }
  // Starting from the lobby creates a new match, not another round in the old match.
  room.roundNumber = 1;
  room.matchScore = { 0: 0, 1: 0 };
  room.roundHistory = [];
  room.recordedRoundNumber = 0;
  room.gameState = createRoundFlow(room.playerCount, 0, room.players.map((player) => player.team));
  return room.gameState;
}

export function applyRoomGameAction(room, playerId, action, payload = {}) {
  const index = playerIndex(room, playerId);
  const state = room.gameState;
  if (!state) throw Object.assign(new Error("The host has not started the game yet."), { status: 409 });

  if (action === "next-round") {
    requireHost(room, playerId);
    if (state.phase !== "complete" && state.phase !== "redeal") {
      throw Object.assign(new Error("The current round must finish before dealing again."), { status: 409 });
    }
    if (room.players.length !== room.playerCount || room.players.some((player) => !player.ready)) {
      throw Object.assign(new Error("Every seat must be filled and every player ready before the next round."), { status: 409 });
    }
    const completedRound = state.phase === "complete";
    const dealer = completedRound
      ? (state.dealerPlayerIndex + 1) % state.playerCount
      : state.dealerPlayerIndex;
    // An all-pass redeal is another deal attempt for the same round.
    // Advance the round number and dealer only after a completed round.
    room.roundNumber = (room.roundNumber || 1) + (completedRound ? 1 : 0);
    room.gameState = createRoundFlow(room.playerCount, dealer, room.players.map((player) => player.team));
    return room.gameState;
  }

  requireTurn(state, index);
  if (action === "bid" && state.phase === "bidding") {
    room.gameState = bidInRound(state, payload.amount);
  } else if (action === "pass" && state.phase === "bidding") {
    room.gameState = passInRound(state);
  } else if (action === "trump" && state.phase === "trump-selection") {
    room.gameState = chooseRoundTrump(state, index, payload.cardId);
  } else if (action === "play" && state.phase === "playing") {
    room.gameState = playInRound(state, index, payload.cardId);
    recordCompletedRound(room, room.gameState);
  } else {
    throw Object.assign(new Error("That action is not valid during the current game phase."), { status: 409 });
  }
  return room.gameState;
}

export function getPlayerGameView(room, playerId) {
  const index = playerIndex(room, playerId);
  const state = room.gameState;
  if (!state) return null;

  let hand = [];
  let currentPlayerIndex = null;
  let trumpSuit = null;
  let reservedTrumpCard = null;
  let revealedTrumpIndicator = null;
  let trick = null;
  let completedTricks = [];
  let winningBid = state.bidding.highestBid;

  if (state.phase === "bidding" || state.phase === "trump-selection" || state.phase === "redeal") {
    hand = state.initialDeal.hands[index] || [];
    if (state.phase === "bidding") currentPlayerIndex = state.bidding.currentPlayerIndex;
    if (state.phase === "trump-selection") currentPlayerIndex = state.bidding.highestBid?.playerIndex ?? null;
  } else if (state.phase === "playing") {
    hand = state.currentTrick.hands[index] || [];
    currentPlayerIndex = (state.currentTrick.leaderPlayerIndex + state.currentTrick.plays.length) % state.playerCount;
    trumpSuit = state.currentTrick.trumpRevealed ? state.currentTrick.trumpSuit : null;
    if (state.currentTrick.trumpRevealed) revealedTrumpIndicator = state.round.trumpIndicator.card;
    if (state.currentTrick.trumpIndicator?.playerIndex === index) reservedTrumpCard = state.currentTrick.trumpIndicator.card;
    trick = getTrickView(state.currentTrick, index);
    completedTricks = state.completedTricks.map((result) => ({
      winnerPlayerIndex: result.winnerPlayerIndex,
      leadSuit: result.leadSuit,
      plays: result.plays.map((play) => ({
        playerIndex: play.playerIndex,
        card: play.faceDown && !state.currentTrick.trumpRevealed && play.playerIndex !== index ? null : play.card,
        faceDown: play.faceDown && !state.currentTrick.trumpRevealed && play.playerIndex !== index,
      })),
    }));
    winningBid = state.round.winningBid;
  } else if (state.phase === "complete") {
    trumpSuit = state.round.trumpSuit;
    revealedTrumpIndicator = state.round.trumpIndicator.card;
    winningBid = state.round.winningBid;
    completedTricks = state.completedTricks.map((result) => ({
      winnerPlayerIndex: result.winnerPlayerIndex,
      leadSuit: result.leadSuit,
      plays: result.plays.map((play) => ({ playerIndex: play.playerIndex, card: play.card, faceDown: false })),
    }));
  }

  return {
    phase: state.phase,
    roundNumber: room.roundNumber || 1,
    playerCount: state.playerCount,
    dealerPlayerIndex: state.dealerPlayerIndex,
    yourPlayerIndex: index,
    currentPlayerIndex,
    teamByPlayer: state.teamByPlayer,
    players: room.players.map(({ id, name, team, ready, isHost }, playerIndex) => ({ id, name, team, ready, isHost, cardCount: state.phase === "playing" ? (state.currentTrick.hands[playerIndex]?.length ?? 0) : state.phase === "complete" ? 0 : (state.initialDeal.hands[playerIndex]?.length ?? 0) })),
    hand,
    bidding: state.bidding,
    winningBid,
    trumpSuit,
    reservedTrumpCard,
    revealedTrumpIndicator,
    trick,
    completedTricks,
    score: state.phase === "complete" ? state.score : null,
    matchScore: room.matchScore ?? { 0: 0, 1: 0 },
    roundHistory: room.roundHistory ?? [],
    canStartNextRound: state.phase === "complete" || state.phase === "redeal",
  };
}

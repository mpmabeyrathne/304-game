import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRoomGameAction,
  getPlayerGameView,
  startRoomGame,
  recordCompletedRound,
} from "./game.mjs";

function makeRoom(playerCount = 4) {
  const players = Array.from({ length: playerCount }, (_, index) => ({
    id: `player-${index}`,
    name: `Player ${index + 1}`,
    team: index % 2,
    ready: true,
    isHost: index === 0,
  }));
  return {
    code: "ABC234",
    playerCount,
    hostPlayerId: players[0].id,
    players,
    gameState: null,
    roundNumber: 0,
  };
}

test("only the host can start a full room when every player is ready", () => {
  const room = makeRoom();
  assert.throws(() => startRoomGame(room, "player-1"), /Only the room host/);
  room.players[3].ready = false;
  assert.throws(() => startRoomGame(room, "player-0"), /Every player must be ready/);
  room.players[3].ready = true;
  assert.equal(startRoomGame(room, "player-0").phase, "bidding");
});

test("4-player game starts with private initial hands and correct bidding turn", () => {
  const room = makeRoom(4);
  startRoomGame(room, "player-0");
  const view = getPlayerGameView(room, "player-2");
  assert.equal(view.phase, "bidding");
  assert.equal(view.hand.length, 3);
  assert.equal(view.currentPlayerIndex, 1);
  assert.equal("hands" in view, false);
  assert.equal("remainingDeck" in view, false);
});

test("server rejects actions from players whose turn it is not", () => {
  const room = makeRoom(4);
  startRoomGame(room, "player-0");
  assert.throws(
    () => applyRoomGameAction(room, "player-0", "bid", { amount: 200 }),
    /It is not your turn/,
  );
  applyRoomGameAction(room, "player-1", "bid", { amount: 200 });
  assert.equal(room.gameState.bidding.highestBid.amount, 200);
});

test("6-player rooms start with two private cards per player", () => {
  const room = makeRoom(6);
  startRoomGame(room, "player-0");
  const view = getPlayerGameView(room, "player-5");
  assert.equal(view.playerCount, 6);
  assert.equal(view.hand.length, 2);
  assert.equal(view.teamByPlayer.length, 6);
});

test("bidding advances into trump selection and reserves the bidder's indicator", () => {
  const room = makeRoom(4);
  startRoomGame(room, "player-0");
  applyRoomGameAction(room, "player-1", "bid", { amount: 200 });
  applyRoomGameAction(room, "player-2", "pass");
  applyRoomGameAction(room, "player-3", "pass");
  applyRoomGameAction(room, "player-0", "pass");
  assert.equal(room.gameState.phase, "trump-selection");

  const indicator = room.gameState.initialDeal.hands[1][0];
  applyRoomGameAction(room, "player-1", "trump", { cardId: indicator.id });
  assert.equal(room.gameState.phase, "playing");
  const bidderView = getPlayerGameView(room, "player-1");
  assert.equal(bidderView.reservedTrumpCard.id, indicator.id);
  assert.equal(bidderView.hand.length, 5);
  const opponentView = getPlayerGameView(room, "player-2");
  assert.equal(opponentView.reservedTrumpCard, null);
  assert.equal("hands" in opponentView, false);
});


test("completed rounds are added once to cumulative match scores and history", () => {
  const room = makeRoom(4);
  room.roundNumber = 1;
  room.matchScore = { 0: 0, 1: 0 };
  room.roundHistory = [];
  const completed = {
    phase: "complete",
    score: {
      teamPoints: { 0: 174, 1: 130 },
      bidderTeam: 0,
      bidAmount: 200,
      contractStatus: "failed",
    },
  };

  assert.equal(recordCompletedRound(room, completed), true);
  assert.deepEqual(room.matchScore, { 0: 174, 1: 130 });
  assert.equal(room.roundHistory.length, 1);
  assert.equal(room.roundHistory[0].contractStatus, "failed");
  assert.equal(recordCompletedRound(room, completed), false);
  assert.deepEqual(room.matchScore, { 0: 174, 1: 130 });

  room.roundNumber = 2;
  const secondRound = {
    phase: "complete",
    score: {
      teamPoints: { 0: 90, 1: 214 },
      bidderTeam: 1,
      bidAmount: 210,
      contractStatus: "success",
    },
  };
  assert.equal(recordCompletedRound(room, secondRound), true);
  assert.deepEqual(room.matchScore, { 0: 264, 1: 344 });
  assert.equal(room.roundHistory.length, 2);
});


test("an all-pass redeal keeps the same round number and dealer", () => {
  const room = makeRoom(4);
  room.roundNumber = 3;
  room.gameState = { phase: "redeal", dealerPlayerIndex: 2, playerCount: 4 };

  const next = applyRoomGameAction(room, "player-0", "next-round");

  assert.equal(next.phase, "bidding");
  assert.equal(next.dealerPlayerIndex, 2);
  assert.equal(room.roundNumber, 3);
});

test("a completed round advances the round number and rotates the dealer", () => {
  const room = makeRoom(4);
  room.roundNumber = 3;
  room.gameState = { phase: "complete", dealerPlayerIndex: 2, playerCount: 4 };

  const next = applyRoomGameAction(room, "player-0", "next-round");

  assert.equal(next.phase, "bidding");
  assert.equal(next.dealerPlayerIndex, 3);
  assert.equal(room.roundNumber, 4);
});

test("starting a fresh match resets the previous match score and history", () => {
  const room = makeRoom(4);
  room.roundNumber = 8;
  room.gameState = { phase: "complete", dealerPlayerIndex: 3, playerCount: 4 };
  room.matchScore = { 0: 900, 1: 750 };
  room.roundHistory = [{ roundNumber: 8, teamPoints: { 0: 100, 1: 204 }, bidderTeam: 1, bidAmount: 200, contractStatus: "success" }];
  room.recordedRoundNumber = 8;

  startRoomGame(room, "player-0");

  assert.equal(room.roundNumber, 1);
  assert.deepEqual(room.matchScore, { 0: 0, 1: 0 });
  assert.deepEqual(room.roundHistory, []);
  assert.equal(room.recordedRoundNumber, 0);
});

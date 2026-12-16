import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRoomGameAction,
  getPlayerGameView,
  startRoomGame,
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

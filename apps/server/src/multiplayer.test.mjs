import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const serverFile = fileURLToPath(new URL("./index.mjs", import.meta.url));

async function withRoomServer(playerCount, run) {
  const port = 41000 + (process.pid % 10000) + playerCount;
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const databaseDirectory = mkdtempSync(join(tmpdir(), "304-multiplayer-test-"));
  const child = spawn(process.execPath, [serverFile], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DB_PATH: join(databaseDirectory, "rooms.sqlite"),
    },
    stdio: "ignore",
  });

  async function stopServer() {
    if (child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await Promise.race([exited, delay(1500)]);
  }

  try {
    let healthy = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(`${baseUrl}/health`);
        if (response.ok) {
          healthy = true;
          break;
        }
      } catch { /* Wait for the server to listen. */ }
      await delay(100);
    }
    assert.equal(healthy, true, "room server should start");

    const sessions = new Map();
    async function request(path, body) {
      const withSession = body?.playerId && sessions.has(body.playerId) && !body.sessionToken ? { ...body, sessionToken: sessions.get(body.playerId) } : body;
      const payload = path.includes("/game/") ? { ...withSession, actionId: withSession.actionId || `test-action-${Math.random().toString(36).slice(2, 14)}` } : withSession;
      let requestPath = path;
      if (body === undefined && path.includes("/state?playerId=")) {
        const playerId = new URL(path, baseUrl).searchParams.get("playerId");
        requestPath = `${path}&sessionToken=${sessions.get(playerId)}`;
      }
      const response = await fetch(`${baseUrl}${requestPath}`, { method: body === undefined ? "GET" : "POST", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(payload) });
      const data = await response.json();
      if (data.playerId && data.sessionToken) sessions.set(data.playerId, data.sessionToken);
      return { status: response.status, data };
    }

    await run({ request, playerCount });
  } finally {
    await stopServer();
    rmSync(databaseDirectory, { recursive: true, force: true });
  }
}

async function completeOnlineRound({ request, playerCount }) {
  const names = Array.from({ length: playerCount }, (_, index) => `Player ${index + 1}`);
  const created = await request("/rooms", { name: names[0], playerCount });
  assert.equal(created.status, 201);

  const roomCode = created.data.room.code;
  const players = [{ name: names[0], playerId: created.data.playerId }];
  for (const name of names.slice(1)) {
    const joined = await request(`/rooms/${roomCode}/join`, { name });
    assert.equal(joined.status, 201);
    players.push({ name, playerId: joined.data.playerId });
  }

  for (const player of players) {
    const ready = await request(`/rooms/${roomCode}/ready`, {
      playerId: player.playerId,
      ready: true,
    });
    assert.equal(ready.status, 200);
  }

  const started = await request(`/rooms/${roomCode}/start`, {
    playerId: players[0].playerId,
  });
  assert.equal(started.status, 200);
  assert.equal(started.data.game.phase, "bidding");

  async function viewFor(playerIndex) {
    const result = await request(
      `/rooms/${roomCode}/state?playerId=${players[playerIndex].playerId}`,
    );
    assert.equal(result.status, 200);
    return result.data.game;
  }

  // Establish a minimum contract, then pass around the table to finish bidding.
  let state = await viewFor(0);
  let biddingTurns = 0;
  while (state.phase === "bidding") {
    assert.ok(biddingTurns < playerCount + 1, "bidding should finish");
    const currentPlayerIndex = state.bidding.currentPlayerIndex;
    const action = state.bidding.highestBid === null
      ? "bid"
      : "pass";
    const result = await request(
      `/rooms/${roomCode}/game/${action}`,
      {
        playerId: players[currentPlayerIndex].playerId,
        ...(action === "bid" ? { amount: 200 } : {}),
      },
    );
    assert.equal(result.status, 200);
    state = await viewFor(currentPlayerIndex);
    biddingTurns += 1;
  }

  assert.equal(state.phase, "trump-selection");
  const bidderIndex = state.bidding.highestBid.playerIndex;
  const bidderView = await viewFor(bidderIndex);
  assert.ok(bidderView.hand.length >= 2);
  const trumpSelection = await request(`/rooms/${roomCode}/game/trump`, {
    playerId: players[bidderIndex].playerId,
    cardId: bidderView.hand[0].id,
  });
  assert.equal(trumpSelection.status, 200);
  assert.equal(trumpSelection.data.game.phase, "playing");
  state = trumpSelection.data.game;

  // Play through every trick using each player's private view and a legal follow-suit choice.
  let playedCards = 0;
  while (state.phase !== "complete") {
    assert.ok(playedCards < 24, "a round must finish within 24 card plays");
    const currentPlayerIndex = state.currentPlayerIndex;
    const playerView = await viewFor(currentPlayerIndex);
    assert.equal(playerView.phase, "playing");
    const hand = playerView.hand;
    const trick = playerView.trick;
    const leadSuit = trick.leadSuit;
    const canFollow = leadSuit
      ? hand.find((card) => card.suit === leadSuit)
      : undefined;

    let cardId;
    if (canFollow) {
      cardId = canFollow.id;
    } else if (
      playerView.reservedTrumpCard &&
      !trick.trumpRevealed &&
      leadSuit !== null && playerView.reservedTrumpCard.suit !== leadSuit
    ) {
      // The bidder must use the reserved indicator when cutting before trump is revealed.
      cardId = playerView.reservedTrumpCard.id;
    } else {
      const isBidder = playerView.winningBid?.playerIndex === currentPlayerIndex;
      const reservedSuit = isBidder && !trick.trumpRevealed
        ? playerView.reservedTrumpCard?.suit
        : undefined;
      const safeCard = hand.find((card) => card.suit !== reservedSuit);
      if (safeCard) {
        cardId = safeCard.id;
      } else if (isBidder && playerView.reservedTrumpCard) {
        // If the bidder has no non-trump cards left, the reserved indicator is the only legal lead.
        cardId = playerView.reservedTrumpCard.id;
      } else {
        assert.fail("player should have a legal card to play");
      }
    }

    const played = await request(`/rooms/${roomCode}/game/play`, {
      playerId: players[currentPlayerIndex].playerId,
      cardId,
    });
    assert.equal(played.status, 200, played.data.error);
    state = played.data.game;
    playedCards += 1;
  }

  assert.equal(playedCards, 24);
  assert.equal(state.completedTricks.length, 24 / playerCount);
  assert.equal(
    state.completedTricks.reduce((total, trickResult) => total + trickResult.plays.length, 0),
    24,
  );
  assert.equal(state.score.teamPoints[0] + state.score.teamPoints[1], 304);
  assert.equal(state.roundHistory.length, 1);
  assert.equal(state.roundHistory[0].roundNumber, 1);
  assert.equal(
    state.matchScore[0] + state.matchScore[1],
    304,
    "cumulative match score should include all points from the completed round",
  );

  // Every seat must see the same completed result and cumulative score.
  for (let playerIndex = 0; playerIndex < playerCount; playerIndex += 1) {
    const finalView = await viewFor(playerIndex);
    assert.equal(finalView.phase, "complete");
    assert.deepEqual(finalView.score.teamPoints, state.score.teamPoints);
    assert.deepEqual(finalView.matchScore, state.matchScore);
    assert.equal(finalView.roundHistory.length, 1);
  }
}

test("4-player online room completes a full round and scores all 304 points", async () => {
  await withRoomServer(4, completeOnlineRound);
});

test("6-player online room completes a full round and scores all 304 points", async () => {
  await withRoomServer(6, completeOnlineRound);
});

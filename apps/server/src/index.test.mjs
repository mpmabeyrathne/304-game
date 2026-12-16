import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const serverFile = fileURLToPath(new URL("./index.mjs", import.meta.url));

test("room server source has valid Node.js syntax", () => {
  const result = spawnSync(process.execPath, ["--check", serverFile], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("HTTP room flow starts a game and returns player-private state", async (t) => {
  const port = 40000 + (process.pid % 20000);
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const databaseDirectory = mkdtempSync(join(tmpdir(), "304-game-test-"));
  const databasePath = join(databaseDirectory, "rooms.sqlite");
  let child;

  function startServer() {
    child = spawn(process.execPath, [serverFile], {
      env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DB_PATH: databasePath },
      stdio: "ignore",
    });
  }

  async function waitForServer() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const response = await fetch(`${baseUrl}/health`);
        if (response.ok) return;
      } catch { /* Wait for the child process to listen. */ }
      await delay(100);
    }
    assert.fail("room server should start");
  }

  async function stopServer() {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await Promise.race([exited, delay(1000)]);
  }

  t.after(async () => {
    await stopServer();
    rmSync(databaseDirectory, { recursive: true, force: true });
  });

  startServer();
  await waitForServer();

  const sessions = new Map();
  async function post(path, body) {
    const withSession = body.playerId && sessions.has(body.playerId) && !body.sessionToken ? { ...body, sessionToken: sessions.get(body.playerId) } : body;
    const payload = path.includes("/game/") ? { ...withSession, actionId: withSession.actionId || `test-action-${Math.random().toString(36).slice(2, 14)}` } : withSession;
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json();
    if (data.playerId && data.sessionToken) sessions.set(data.playerId, data.sessionToken);
    return { response, data };
  }

  const created = await post("/rooms", { name: "Host", playerCount: 4 });
  assert.equal(created.response.status, 201);
  const roomCode = created.data.room.code;
  const players = [{ name: "Host", playerId: created.data.playerId }];
  for (const name of ["Player 2", "Player 3", "Player 4"]) {
    const joined = await post(`/rooms/${roomCode}/join`, { name });
    assert.equal(joined.response.status, 201);
    players.push({ name, playerId: joined.data.playerId });
  }

  for (const player of players) {
    const ready = await post(`/rooms/${roomCode}/ready`, { playerId: player.playerId, ready: true });
    assert.equal(ready.response.status, 200);
  }

  const started = await post(`/rooms/${roomCode}/start`, { playerId: players[0].playerId });
  assert.equal(started.response.status, 200);
  assert.equal(started.data.game.phase, "bidding");

  const privateState = await fetch(`${baseUrl}/rooms/${roomCode}/state?playerId=${players[0].playerId}&sessionToken=${sessions.get(players[0].playerId)}`);
  assert.equal(privateState.status, 200);
  const view = (await privateState.json()).game;
  assert.equal(view.hand.length, 3);
  assert.equal("hands" in view, false);
  assert.equal("remainingDeck" in view, false);

  const wrongTurn = await post(`/rooms/${roomCode}/game/bid`, { playerId: players[0].playerId, amount: 200 });
  assert.equal(wrongTurn.response.status, 409);
  const bidAction = { playerId: players[1].playerId, amount: 200, actionId: "bid-retry-12345" };
  const validBid = await post(`/rooms/${roomCode}/game/bid`, bidAction);
  assert.equal(validBid.response.status, 200);
  assert.equal(validBid.data.game.winningBid.amount, 200);
  const retriedBid = await post(`/rooms/${roomCode}/game/bid`, bidAction);
  assert.equal(retriedBid.response.status, 200);
  assert.equal(retriedBid.data.duplicate, true);
  assert.equal(retriedBid.data.game.winningBid.amount, 200);

  const reconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: players[0].playerId });
  assert.equal(reconnect.response.status, 200);
  assert.equal(reconnect.data.playerId, players[0].playerId);
  assert.equal(reconnect.data.room.players.length, 4);
  assert.equal(reconnect.data.room.players[0].id, players[0].playerId);
  assert.equal(reconnect.data.game.phase, "bidding");
  assert.equal(reconnect.data.game.hand.length, 3);

  const invalidReconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: "unknown-player" });
  assert.equal(invalidReconnect.response.status, 403);

  for (const playerIndex of [2, 3, 0]) {
    const passed = await post(`/rooms/${roomCode}/game/pass`, { playerId: players[playerIndex].playerId });
    assert.equal(passed.response.status, 200);
  }
  const trumpReconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: players[1].playerId });
  assert.equal(trumpReconnect.response.status, 200);
  assert.equal(trumpReconnect.data.game.phase, "trump-selection");
  const bidderState = await fetch(`${baseUrl}/rooms/${roomCode}/state?playerId=${players[1].playerId}&sessionToken=${sessions.get(players[1].playerId)}`);
  const bidderGame = (await bidderState.json()).game;
  const selectedTrump = await post(`/rooms/${roomCode}/game/trump`, { playerId: players[1].playerId, cardId: bidderGame.hand[0].id });
  assert.equal(selectedTrump.response.status, 200);
  assert.equal(selectedTrump.data.game.phase, "playing");
  const playingReconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: players[2].playerId });
  assert.equal(playingReconnect.response.status, 200);
  assert.equal(playingReconnect.data.game.phase, "playing");

  await stopServer();
  startServer();
  await waitForServer();

  const restored = await post(`/rooms/${roomCode}/reconnect`, { playerId: players[0].playerId });
  assert.equal(restored.response.status, 200);
  assert.equal(restored.data.room.players.length, 4);
  assert.equal(restored.data.game.phase, "playing");
  assert.ok(restored.data.game.hand.length >= 1);
  assert.equal(restored.data.game.winningBid.amount, 200);
});

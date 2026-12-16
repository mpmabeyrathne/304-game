import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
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
  const child = spawn(process.execPath, [serverFile], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
    stdio: "ignore",
  });
  t.after(async () => {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(1000),
    ]);
  });

  let healthy = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) { healthy = true; break; }
    } catch { /* Wait for the child process to listen. */ }
    await delay(100);
  }
  assert.equal(healthy, true, "room server should start");

  async function post(path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { response, data: await response.json() };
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

  const privateState = await fetch(`${baseUrl}/rooms/${roomCode}/state?playerId=${players[0].playerId}`);
  const view = (await privateState.json()).game;
  assert.equal(view.hand.length, 3);
  assert.equal("hands" in view, false);
  assert.equal("remainingDeck" in view, false);

  const wrongTurn = await post(`/rooms/${roomCode}/game/bid`, { playerId: players[0].playerId, amount: 200 });
  assert.equal(wrongTurn.response.status, 409);
  const validBid = await post(`/rooms/${roomCode}/game/bid`, { playerId: players[1].playerId, amount: 200 });
  assert.equal(validBid.response.status, 200);
  assert.equal(validBid.data.game.winningBid.amount, 200);

  const reconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: players[0].playerId });
  assert.equal(reconnect.response.status, 200);
  assert.equal(reconnect.data.playerId, players[0].playerId);
  assert.equal(reconnect.data.room.players.length, 4);
  assert.equal(reconnect.data.room.players[0].id, players[0].playerId);
  assert.equal(reconnect.data.game.phase, "bidding");
  assert.equal(reconnect.data.game.hand.length, 3);

  const invalidReconnect = await post(`/rooms/${roomCode}/reconnect`, { playerId: "unknown-player" });
  assert.equal(invalidReconnect.response.status, 404);
});

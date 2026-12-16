import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const serverFile = fileURLToPath(new URL("./index.mjs", import.meta.url));

async function withServer(run, extraEnv = {}) {
  const port = 43000 + (process.pid % 10000);
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const directory = mkdtempSync(join(tmpdir(), "304-security-test-"));
  const child = spawn(process.execPath, [serverFile], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DB_PATH: join(directory, "rooms.sqlite"), ...extraEnv },
    stdio: "ignore",
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(`${baseUrl}/health`);
        if (response.ok) { ready = true; break; }
      } catch { /* Wait for the server to start. */ }
      await delay(100);
    }
    assert.equal(ready, true, "server should start");
    await run(baseUrl);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await Promise.race([exited, delay(1500)]);
    }
    rmSync(directory, { recursive: true, force: true });
  }
}

const sessions = new Map();
async function post(baseUrl, path, body) {
  const payload = body.playerId && sessions.has(body.playerId) && !body.sessionToken ? { ...body, sessionToken: sessions.get(body.playerId) } : body;
  const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await response.json();
  if (data.playerId && data.sessionToken) sessions.set(data.playerId, data.sessionToken);
  return { status: response.status, data };
}

test("API rejects malformed, non-object, and oversized request bodies", async () => {
  await withServer(async (baseUrl) => {
    const malformed = await fetch(`${baseUrl}/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid",
    });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).error, "Request body must contain valid JSON.");

    const nonObject = await post(baseUrl, "/rooms", ["not", "an", "object"]);
    assert.equal(nonObject.status, 400);

    const oversized = await fetch(`${baseUrl}/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x".repeat(11000), playerCount: 4 }),
    });
    assert.equal(oversized.status, 413);
    assert.equal((await oversized.json()).error, "Request body is too large.");
  });
});

test("private room state and host-only actions reject non-members and non-hosts", async () => {
  await withServer(async (baseUrl) => {
    const created = await post(baseUrl, "/rooms", { name: "Host", playerCount: 4 });
    assert.equal(created.status, 201);
    const code = created.data.room.code;
    const players = [{ id: created.data.playerId, name: "Host" }];
    for (const name of ["Player 2", "Player 3", "Player 4"]) {
      const joined = await post(baseUrl, `/rooms/${code}/join`, { name });
      assert.equal(joined.status, 201);
      assert.match(joined.data.sessionToken, /^[a-f0-9]{64}$/);
      assert.equal("sessionToken" in joined.data.room.players.at(-1), false);
      players.push({ id: joined.data.playerId, name });
    }
    for (const player of players) {
      const ready = await post(baseUrl, `/rooms/${code}/ready`, { playerId: player.id, ready: true });
      assert.equal(ready.status, 200);
    }

    const outsiderState = await fetch(`${baseUrl}/rooms/${code}/state?playerId=outsider&sessionToken=invalid`);
    assert.equal(outsiderState.status, 403);

    assert.match(created.data.sessionToken, /^[a-f0-9]{64}$/);
    assert.equal("sessionToken" in created.data.room.players[0], false);
    const missingToken = await fetch(`${baseUrl}/rooms/${code}/state?playerId=${players[0].id}`);
    assert.equal(missingToken.status, 403);
    const wrongToken = await fetch(`${baseUrl}/rooms/${code}/state?playerId=${players[0].id}&sessionToken=${"0".repeat(64)}`);
    assert.equal(wrongToken.status, 403);
    const stolenToken = await post(baseUrl, `/rooms/${code}/ready`, { playerId: players[1].id, sessionToken: sessions.get(players[0].id), ready: true });
    assert.equal(stolenToken.status, 403);
    const nonHostStart = await post(baseUrl, `/rooms/${code}/start`, { playerId: players[1].id });
    assert.equal(nonHostStart.status, 403);

    const hostStart = await post(baseUrl, `/rooms/${code}/start`, { playerId: players[0].id });
    assert.equal(hostStart.status, 200);
    assert.equal(hostStart.data.game.phase, "bidding");
  });
});


test("room creation is rate limited per client", async () => {
  await withServer(async (baseUrl) => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await post(baseUrl, "/rooms", { name: `Player ${attempt}`, playerCount: 4 });
      assert.equal(result.status, 201);
    }
    const blocked = await post(baseUrl, "/rooms", { name: "Too many", playerCount: 4 });
    assert.equal(blocked.status, 429);
    assert.match(blocked.data.error, /Too many requests/);
  });
});


test("player sessions cannot read or act as another player, and action retries are idempotent", async () => {
  await withServer(async (baseUrl) => {
    const created = await post(baseUrl, "/rooms", { name: "Host", playerCount: 4 });
    const code = created.data.room.code;
    const players = [{ id: created.data.playerId, name: "Host" }];
    for (const name of ["Player 2", "Player 3", "Player 4"]) {
      const joined = await post(baseUrl, `/rooms/${code}/join`, { name });
      players.push({ id: joined.data.playerId, name });
    }

    const hostToken = sessions.get(players[0].id);
    const secondToken = sessions.get(players[1].id);
    const privateStateTheft = await fetch(`${baseUrl}/rooms/${code}/state?playerId=${players[1].id}&sessionToken=${hostToken}`);
    assert.equal(privateStateTheft.status, 403);

    const impersonation = await post(baseUrl, `/rooms/${code}/ready`, {
      playerId: players[1].id,
      sessionToken: hostToken,
      ready: true,
    });
    assert.equal(impersonation.status, 403);

    for (const player of players) {
      const ready = await post(baseUrl, `/rooms/${code}/ready`, { playerId: player.id, ready: true });
      assert.equal(ready.status, 200);
    }
    const started = await post(baseUrl, `/rooms/${code}/start`, { playerId: players[0].id });
    assert.equal(started.status, 200);

    const stateResponse = await fetch(`${baseUrl}/rooms/${code}/state?playerId=${players[0].id}&sessionToken=${hostToken}`);
    const state = (await stateResponse.json()).game;
    const currentIndex = state.bidding.currentPlayerIndex;
    const currentPlayer = players[currentIndex];
    const currentToken = sessions.get(currentPlayer.id);
    const action = state.bidding.highestBid === null ? "bid" : "pass";
    const payload = {
      playerId: currentPlayer.id,
      sessionToken: currentToken,
      actionId: "retry-action-0001",
      ...(action === "bid" ? { amount: 200 } : {}),
    };
    const first = await post(baseUrl, `/rooms/${code}/game/${action}`, payload);
    assert.equal(first.status, 200);
    assert.equal(first.data.duplicate, false);

    const retry = await post(baseUrl, `/rooms/${code}/game/${action}`, payload);
    assert.equal(retry.status, 200);
    assert.equal(retry.data.duplicate, true);
    assert.deepEqual(retry.data.game, first.data.game);

    const reusedByAnotherPlayer = await post(baseUrl, `/rooms/${code}/game/pass`, {
      playerId: players[(currentIndex + 1) % players.length].id,
      sessionToken: sessions.get(players[(currentIndex + 1) % players.length].id),
      actionId: "retry-action-0001",
    });
    assert.equal(reusedByAnotherPlayer.status, 409);
  });
});

test("readiness endpoint checks storage and abandoned rooms are fully removed", async () => {
  await withServer(async (baseUrl) => {
    const readiness = await fetch(`${baseUrl}/ready`);
    assert.equal(readiness.status, 200);
    assert.equal((await readiness.json()).status, "ready");

    const created = await post(baseUrl, "/rooms", { name: "Temporary", playerCount: 4 });
    assert.equal(created.status, 201);
    await delay(700);

    const health = await fetch(`${baseUrl}/health`);
    assert.equal((await health.json()).rooms, 0);
    const reconnect = await post(baseUrl, `/rooms/${created.data.room.code}/reconnect`, {
      playerId: created.data.playerId,
      sessionToken: sessions.get(created.data.playerId),
    });
    assert.equal(reconnect.status, 404);
  }, { ROOM_IDLE_TTL_MS: "300", ROOM_CLEANUP_INTERVAL_MS: "100" });
});

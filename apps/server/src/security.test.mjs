import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const serverFile = fileURLToPath(new URL("./index.mjs", import.meta.url));

async function withServer(run) {
  const port = 43000 + (process.pid % 10000);
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const directory = mkdtempSync(join(tmpdir(), "304-security-test-"));
  const child = spawn(process.execPath, [serverFile], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DB_PATH: join(directory, "rooms.sqlite") },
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

import { createServer } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { applyRoomGameAction, getPlayerGameView, startRoomGame } from "./game.mjs";
import { deleteRoom, loadRooms, saveRoom } from "./storage.mjs";
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || "127.0.0.1";
const rooms = new Map(loadRooms().map((room) => [room.code, room]));
for (const room of rooms.values()) {
  let migrated = false;
  for (const player of room.players) {
    if (typeof player.sessionToken !== "string" || player.sessionToken.length !== 64) {
      player.sessionToken = randomBytes(32).toString("hex");
      migrated = true;
    }
  }
  if (migrated) saveRoom(room);
}
const clients = new Map();
const rateLimits = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000;
function rateLimit(request, path) {
  const now = Date.now();
  const sensitiveRoute = /^\/api\/rooms(?:\/[^/]+\/join)?$/.test(path);
  const limit = sensitiveRoute ? 10 : 120;
  const bucket = sensitiveRoute ? "room-entry" : "api";
  const key = `${request.socket.remoteAddress || "unknown"}:${bucket}`;
  let entry = rateLimits.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateLimits.set(key, entry);
  }
  entry.count += 1;
  if (rateLimits.size > 5000) {
    for (const [entryKey, value] of rateLimits) if (now >= value.resetAt) rateLimits.delete(entryKey);
  }
  return entry.count > limit ? { limit, resetAt: entry.resetAt } : null;
}
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function createCode() {
  let code;
  do { code = Array.from(randomBytes(6), (byte) => CODE_CHARS[byte % CODE_CHARS.length]).join(""); } while (rooms.has(code));
  return code;
}
function publicRoom(room) {
  return { code: room.code, playerCount: room.playerCount, hostPlayerId: room.hostPlayerId, players: room.players.map(({ id, name, team, ready, isHost }) => ({ id, name, team, ready, isHost })) };
}
function publish(room) {
  room.updatedAt = Date.now();
  saveRoom(room);
  const roomPayload = `event: room
data: ${JSON.stringify(publicRoom(room))}

`;
  for (const client of clients.get(room.code) ?? []) {
    client.response.write(roomPayload);
    if (room.gameState && room.players.some((player) => player.id === client.playerId)) {
      client.response.write(`event: game
data: ${JSON.stringify(getPlayerGameView(room, client.playerId))}

`);
    }
  }
}
function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}
async function readBody(request) {
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
    if (Buffer.byteLength(raw, "utf8") > 10000) {
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
  }
  if (!raw) return {};
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), { status: 400 });
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Request body must be a JSON object."), { status: 400 });
  }
  return body;
}
function cleanName(value) { return typeof value === "string" ? value.trim().replace(/[<>\u0000-\u001f]/g, "").slice(0, 18) : ""; }
function findRoom(code) {
  const room = rooms.get(code.toUpperCase());
  if (!room) throw Object.assign(new Error("Room not found. Check the code and try again."), { status: 404 });
  return room;
}
function findPlayer(room, id) {
  if (typeof id !== "string" || !id.trim()) {
    throw Object.assign(new Error("A valid player ID is required."), { status: 400 });
  }
  const player = room.players.find((entry) => entry.id === id);
  if (!player) throw Object.assign(new Error("Player is no longer in this room. Please rejoin."), { status: 404 });
  return player;
}
function requirePlayerSession(room, playerId, sessionToken) {
  let player;
  try { player = findPlayer(room, playerId); }
  catch (error) {
    if (error.status === 404) throw Object.assign(new Error("Invalid player session. Please reconnect."), { status: 403 });
    throw error;
  }
  if (typeof sessionToken !== "string" || !/^[a-f0-9]{64}$/i.test(sessionToken)) {
    throw Object.assign(new Error("A valid player session is required. Please reconnect."), { status: 403 });
  }
  const expected = Buffer.from(player.sessionToken || "", "hex");
  const supplied = Buffer.from(sessionToken, "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw Object.assign(new Error("Invalid player session. Please reconnect."), { status: 403 });
  }
  return player;
}
function removePlayer(room, playerId) {
  room.players = room.players.filter((player) => player.id !== playerId);
  if (!room.players.length) {
    rooms.delete(room.code);
    deleteRoom(room.code);
    for (const client of clients.get(room.code) ?? []) client.response.end();
    clients.delete(room.code);
    return;
  }
  if (!room.players.some((player) => player.isHost)) {
    room.players[0].isHost = true;
    room.hostPlayerId = room.players[0].id;
  }
  publish(room);
}
const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://localhost");
  const path = url.pathname.replace(/\/$/, "") || "/";
  const limited = rateLimit(request, path);
  if (limited) {
    response.setHeader("Retry-After", String(Math.max(1, Math.ceil((limited.resetAt - Date.now()) / 1000))));
    response.setHeader("RateLimit-Limit", String(limited.limit));
    response.setHeader("RateLimit-Remaining", "0");
    return sendJson(response, 429, { error: "Too many requests. Please wait before trying again." });
  }
  if (request.method === "GET" && path === "/api/health") return sendJson(response, 200, { status: "ok", rooms: rooms.size });
  const eventsMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/events$/i);
  if (request.method === "GET" && eventsMatch) {
    let room;
    try { room = findRoom(eventsMatch[1]); } catch (error) { return sendJson(response, error.status || 500, { error: error.message }); }
    const playerId = url.searchParams.get("playerId") || "";
    try { requirePlayerSession(room, playerId, url.searchParams.get("sessionToken")); } catch (error) { return sendJson(response, error.status || 403, { error: error.message }); }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    response.write(`event: room
data: ${JSON.stringify(publicRoom(room))}

`);
    if (room.gameState) response.write(`event: game
data: ${JSON.stringify(getPlayerGameView(room, playerId))}

`);
    if (!clients.has(room.code)) clients.set(room.code, new Set());
    const client = { response, playerId };
    clients.get(room.code).add(client);
    const heartbeat = setInterval(() => {
      if (!response.writableEnded && response.writable) response.write(": keep-alive\n\n");
    }, 20000);
    response.on("close", () => {
      clearInterval(heartbeat);
      const listeners = clients.get(room.code);
      listeners?.delete(client);
      if (listeners?.size === 0) clients.delete(room.code);
    });
    return;
  }
  try {
    const body = await readBody(request);
    if (request.method === "POST" && path === "/api/rooms") {
      const name = cleanName(body.name), playerCount = Number(body.playerCount);
      if (!name) return sendJson(response, 400, { error: "Enter a display name before creating a room." });
      if (playerCount !== 4 && playerCount !== 6) return sendJson(response, 400, { error: "A room must have 4 or 6 players." });
      const code = createCode(), playerId = randomUUID(), sessionToken = randomBytes(32).toString("hex");
      const room = { code, playerCount, hostPlayerId: playerId, players: [{ id: playerId, sessionToken, name, team: 0, ready: false, isHost: true }], gameState: null, roundNumber: 0, matchScore: { 0: 0, 1: 0 }, roundHistory: [], recordedRoundNumber: 0, updatedAt: Date.now() };
      rooms.set(code, room); publish(room);
      return sendJson(response, 201, { room: publicRoom(room), playerId, sessionToken });
    }
    const join = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/join$/i);
    if (request.method === "POST" && join) {
      const room = findRoom(join[1]), name = cleanName(body.name);
      if (room.gameState && room.gameState.phase !== "complete" && room.gameState.phase !== "redeal") return sendJson(response, 409, { error: "This game has already started." });
      if (!name) return sendJson(response, 400, { error: "Enter a display name before joining." });
      if (room.players.length >= room.playerCount) return sendJson(response, 409, { error: "This room is full." });
      if (room.players.some((player) => player.name.toLowerCase() === name.toLowerCase())) return sendJson(response, 409, { error: "That display name is already in this room." });
      const playerId = randomUUID(), sessionToken = randomBytes(32).toString("hex");
      room.players.push({ id: playerId, sessionToken, name, team: room.players.length % 2, ready: false, isHost: false });
      publish(room);
      return sendJson(response, 201, { room: publicRoom(room), playerId, sessionToken });
    }
    const reconnect = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/reconnect$/i);
    if (request.method === "POST" && reconnect) {
      const room = findRoom(reconnect[1]);
      requirePlayerSession(room, body.playerId, body.sessionToken);
      return sendJson(response, 200, { room: publicRoom(room), playerId: body.playerId, game: getPlayerGameView(room, body.playerId) });
    }
    const ready = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ready$/i);
    if (request.method === "POST" && ready) {
      const room = findRoom(ready[1]), player = requirePlayerSession(room, body.playerId, body.sessionToken);
      if (room.gameState && room.gameState.phase !== "complete" && room.gameState.phase !== "redeal") return sendJson(response, 409, { error: "Readiness cannot change during an active round." });
      player.ready = Boolean(body.ready); publish(room);
      return sendJson(response, 200, { room: publicRoom(room) });
    }
    const start = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/start$/i);
    if (request.method === "POST" && start) {
      const room = findRoom(start[1]);
      requirePlayerSession(room, body.playerId, body.sessionToken);
      startRoomGame(room, body.playerId);
      publish(room);
      return sendJson(response, 200, { game: getPlayerGameView(room, body.playerId) });
    }
    const state = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/state$/i);
    if (request.method === "GET" && state) {
      const room = findRoom(state[1]), playerId = url.searchParams.get("playerId") || "";
      requirePlayerSession(room, playerId, url.searchParams.get("sessionToken"));
      return sendJson(response, 200, { game: getPlayerGameView(room, playerId) });
    }
    const gameAction = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/game\/(bid|pass|trump|play|next-round)$/i);
    if (request.method === "POST" && gameAction) {
      const room = findRoom(gameAction[1]);
      requirePlayerSession(room, body.playerId, body.sessionToken);
      applyRoomGameAction(room, body.playerId, gameAction[2], body);
      publish(room);
      return sendJson(response, 200, { game: getPlayerGameView(room, body.playerId) });
    }
    const leave = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/leave$/i);
    if (request.method === "POST" && leave) {
      const room = findRoom(leave[1]); requirePlayerSession(room, body.playerId, body.sessionToken);
      if (room.gameState && room.gameState.phase !== "complete" && room.gameState.phase !== "redeal") return sendJson(response, 409, { error: "Finish the current round before leaving the room." });
      removePlayer(room, body.playerId);
      return sendJson(response, 200, { ok: true });
    }
    return sendJson(response, 404, { error: "Endpoint not found." });
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
    if (status === 500) console.error("Unhandled room API error:", error);
    return sendJson(response, status, {
      error: status === 500 ? "Internal server error." : error.message,
    });
  }
});
setInterval(() => { const expiry = Date.now() - 2 * 60 * 60 * 1000; for (const room of rooms.values()) if (room.updatedAt < expiry) removePlayer(room, room.hostPlayerId); }, 10 * 60 * 1000).unref();
server.listen(PORT, HOST, () => console.log(`304 room server listening on http://${HOST}:${PORT}`));

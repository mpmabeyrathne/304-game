import { createServer } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { applyRoomGameAction, getPlayerGameView, startRoomGame } from "./game.mjs";
import { closeDatabase, deleteRoom, loadRooms, saveRoom, storageHealthCheck } from "./storage.mjs";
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
const ROOM_IDLE_TTL_MS = Number(process.env.ROOM_IDLE_TTL_MS || 2 * 60 * 60 * 1000);
const ROOM_ACTIVE_TTL_MS = Number(process.env.ROOM_ACTIVE_TTL_MS || 24 * 60 * 60 * 1000);
const ROOM_CLEANUP_INTERVAL_MS = Number(process.env.ROOM_CLEANUP_INTERVAL_MS || 60 * 1000);
const PLAYER_DISCONNECT_GRACE_MS = Number(process.env.PLAYER_DISCONNECT_GRACE_MS || 5 * 60 * 1000);
const startedAt = Date.now();
let shuttingDown = false;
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
function isPlayerConnected(roomCode, playerId) {
  return [...(clients.get(roomCode) ?? [])].some((client) => client.playerId === playerId && !client.response.writableEnded);
}
function publicRoom(room) {
  return { code: room.code, playerCount: room.playerCount, hostPlayerId: room.hostPlayerId, players: room.players.map(({ id, name, team, ready, isHost }) => ({ id, name, team, ready, isHost, isOnline: isPlayerConnected(room.code, id) })) };
}
function publish(room) {
  room.revision = (room.revision || 0) + 1;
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
  player.lastSeenAt = Date.now();
  player.disconnectedAt = null;
  room.updatedAt = player.lastSeenAt;
  saveRoom(room);
  return player;
}
function destroyRoom(room, reason = "expired") {
  rooms.delete(room.code);
  deleteRoom(room.code);
  for (const client of clients.get(room.code) ?? []) {
    if (!client.response.writableEnded) {
      client.response.write(`event: room-closed\ndata: ${JSON.stringify({ code: room.code, reason })}\n\n`);
      client.response.end();
    }
  }
  clients.delete(room.code);
}
function removePlayer(room, playerId) {
  const listeners = clients.get(room.code);
  for (const client of listeners ?? []) {
    if (client.playerId === playerId) {
      if (!client.response.writableEnded) client.response.end();
      listeners.delete(client);
    }
  }
  if (listeners?.size === 0) clients.delete(room.code);
  room.players = room.players.filter((player) => player.id !== playerId);
  if (!room.players.length) {
    destroyRoom(room, "empty");
    return;
  }
  if (!room.players.some((player) => player.isHost)) {
    room.players[0].isHost = true;
    room.hostPlayerId = room.players[0].id;
  }
  publish(room);
}
const server = createServer(async (request, response) => {
  const requestId = randomUUID();
  const requestStartedAt = Date.now();
  response.setHeader("X-Request-Id", requestId);
  const url = new URL(request.url || "/", "http://localhost");
  const path = url.pathname.replace(/\/$/, "") || "/";
  const limited = rateLimit(request, path);
  if (limited) {
    response.setHeader("Retry-After", String(Math.max(1, Math.ceil((limited.resetAt - Date.now()) / 1000))));
    response.setHeader("RateLimit-Limit", String(limited.limit));
    response.setHeader("RateLimit-Remaining", "0");
    return sendJson(response, 429, { error: "Too many requests. Please wait before trying again." });
  }
  if (request.method === "GET" && path === "/api/health") {
    return sendJson(response, 200, { status: "ok", rooms: rooms.size, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
  }
  if (request.method === "GET" && path === "/api/ready") {
    try {
      storageHealthCheck();
      return sendJson(response, 200, { status: "ready", rooms: rooms.size });
    } catch (error) {
      console.error(JSON.stringify({ level: "error", event: "readiness_check_failed", requestId, message: error.message }));
      return sendJson(response, 503, { status: "not-ready", error: "Storage is unavailable." });
    }
  }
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
    room.updatedAt = Date.now();
    saveRoom(room);
    const connectedPlayer = findPlayer(room, playerId);
    connectedPlayer.disconnectedAt = null;
    connectedPlayer.lastSeenAt = Date.now();
    saveRoom(room);
    const client = { response, playerId };
    clients.get(room.code).add(client);
    publish(room);
    const heartbeat = setInterval(() => {
      if (!response.writableEnded && response.writable) response.write(": keep-alive\n\n");
    }, 20000);
    response.on("close", () => {
      clearInterval(heartbeat);
      const listeners = clients.get(room.code);
      listeners?.delete(client);
      if (![...(listeners ?? [])].some((entry) => entry.playerId === playerId)) {
        const currentRoom = rooms.get(room.code);
        const currentPlayer = currentRoom?.players.find((entry) => entry.id === playerId);
        if (currentPlayer) { currentPlayer.disconnectedAt = Date.now(); currentPlayer.lastSeenAt = Date.now(); saveRoom(currentRoom); }
      }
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
      const room = { code, playerCount, hostPlayerId: playerId, players: [{ id: playerId, sessionToken, name, team: 0, ready: false, isHost: true, lastSeenAt: Date.now() }], gameState: null, roundNumber: 0, matchScore: { 0: 0, 1: 0 }, roundHistory: [], recordedRoundNumber: 0, revision: 0, processedActions: [], updatedAt: Date.now() };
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
      room.players.push({ id: playerId, sessionToken, name, team: room.players.length % 2, ready: false, isHost: false, lastSeenAt: Date.now() });
      publish(room);
      return sendJson(response, 201, { room: publicRoom(room), playerId, sessionToken });
    }
    const reconnect = path.match(/^\/api\/rooms\/([A-Z0-9]{6})\/reconnect$/i);
    if (request.method === "POST" && reconnect) {
      const room = findRoom(reconnect[1]);
      requirePlayerSession(room, body.playerId, body.sessionToken);
      return sendJson(response, 200, { room: publicRoom(room), playerId: body.playerId, game: getPlayerGameView(room, body.playerId), revision: room.revision || 0 });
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
      const actionId = body.actionId;
      if (typeof actionId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(actionId)) {
        return sendJson(response, 400, { error: "A unique action ID is required for every game action." });
      }
      const previous = (room.processedActions || []).find((entry) => entry.id === actionId);
      if (previous) {
        if (previous.playerId !== body.playerId || previous.action !== gameAction[2]) return sendJson(response, 409, { error: "This action ID has already been used." });
        return sendJson(response, 200, { game: previous.game, revision: previous.revision, duplicate: true });
      }
      applyRoomGameAction(room, body.playerId, gameAction[2], body);
      const game = getPlayerGameView(room, body.playerId);
      if (actionId) {
        room.processedActions ??= [];
        room.processedActions.push({ id: actionId, playerId: body.playerId, action: gameAction[2], game, revision: (room.revision || 0) + 1 });
        if (room.processedActions.length > 100) room.processedActions.splice(0, room.processedActions.length - 100);
      }
      publish(room);
      return sendJson(response, 200, { game, revision: room.revision || 0, duplicate: false });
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
    if (status === 500) console.error(JSON.stringify({ level: "error", event: "request_failed", requestId, method: request.method, path, durationMs: Date.now() - requestStartedAt, message: error.message, stack: error.stack }));
    return sendJson(response, status, {
      error: status === 500 ? "Internal server error." : error.message,
      requestId,
    });
  }
});
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const activeRound = room.gameState && !["complete", "redeal"].includes(room.gameState.phase);
    // Preserve seats during a live hand; reclaim disconnected seats once the hand ends.
    if (!activeRound) {
      for (const player of [...room.players]) {
        const disconnectedAt = player.disconnectedAt || player.lastSeenAt || room.updatedAt || 0;
        if (!isPlayerConnected(room.code, player.id) && now - disconnectedAt >= PLAYER_DISCONNECT_GRACE_MS) {
          removePlayer(room, player.id);
          if (!rooms.has(room.code)) break;
        }
      }
    }
    if (!rooms.has(room.code)) continue;
    const connected = room.players.filter((player) => isPlayerConnected(room.code, player.id));
    const host = room.players.find((player) => player.id === room.hostPlayerId);
    if (host && !isPlayerConnected(room.code, host.id) && connected.length > 0 && !activeRound) {
      const replacement = connected[0];
      for (const player of room.players) player.isHost = player.id === replacement.id;
      room.hostPlayerId = replacement.id;
      publish(room);
    }
    const ttl = activeRound ? ROOM_ACTIVE_TTL_MS : ROOM_IDLE_TTL_MS;
    if (connected.length === 0 && now - (room.updatedAt || 0) >= ttl) destroyRoom(room, "expired");
  }
}, Math.max(100, ROOM_CLEANUP_INTERVAL_MS));
cleanupTimer.unref();

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);
  console.log(JSON.stringify({ level: "info", event: "server_shutdown", signal, rooms: rooms.size }));
  for (const listeners of clients.values()) {
    for (const client of listeners) if (!client.response.writableEnded) client.response.end();
  }
  clients.clear();
  server.close(() => {
    try { closeDatabase(); } catch (error) {
      console.error(JSON.stringify({ level: "error", event: "database_close_failed", message: error.message }));
    }
  });
  server.closeAllConnections?.();
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
server.listen(PORT, HOST, () => console.log(JSON.stringify({ level: "info", event: "server_started", host: HOST, port: PORT, nodeEnv: process.env.NODE_ENV || "development" })));

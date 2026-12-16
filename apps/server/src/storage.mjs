import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const defaultDatabasePath = fileURLToPath(new URL("../data/rooms.sqlite", import.meta.url));
const databasePath = resolve(process.env.DB_PATH || defaultDatabasePath);

mkdirSync(dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const selectRooms = database.prepare("SELECT state_json FROM rooms");
const saveRoomStatement = database.prepare(`
  INSERT INTO rooms (code, state_json, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(code) DO UPDATE SET
    state_json = excluded.state_json,
    updated_at = excluded.updated_at
`);
const deleteRoomStatement = database.prepare("DELETE FROM rooms WHERE code = ?");

export function loadRooms() {
  return selectRooms.all().map((row) => JSON.parse(row.state_json));
}

export function saveRoom(room) {
  saveRoomStatement.run(room.code, JSON.stringify(room), room.updatedAt);
}

export function deleteRoom(code) {
  deleteRoomStatement.run(code);
}

export function storageHealthCheck() {
  database.prepare("SELECT 1 AS ok").get();
  return true;
}

export function closeDatabase() {
  database.close();
}

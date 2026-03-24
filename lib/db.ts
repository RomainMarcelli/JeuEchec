import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

// Single-file SQLite storage for profile and game history.
const DB_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DB_DIR, "echec.db");

mkdirSync(DB_DIR, { recursive: true });

const globalForDb = globalThis as unknown as { sqlite?: Database.Database };
const globalForSchema = globalThis as unknown as { sqliteSchemaReady?: boolean };

export const db = globalForDb.sqlite ?? new Database(DB_PATH);

if (!globalForDb.sqlite) {
  db.pragma("busy_timeout = 5000");
  globalForDb.sqlite = db;
}

export function ensureSchema(): void {
  if (globalForSchema.sqliteSchemaReady) {
    return;
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      initialElo INTEGER NOT NULL,
      currentElo INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      createdAt TEXT NOT NULL,
      result TEXT NOT NULL,
      playerColor TEXT NOT NULL,
      botElo INTEGER NOT NULL,
      opening TEXT,
      pgn TEXT NOT NULL,
      moves TEXT NOT NULL,
      analysis TEXT NOT NULL,
      eloBefore INTEGER NOT NULL,
      eloAfter INTEGER NOT NULL,
      profileId INTEGER NOT NULL,
      FOREIGN KEY(profileId) REFERENCES profile(id)
    );
  `);
  globalForSchema.sqliteSchemaReady = true;
}

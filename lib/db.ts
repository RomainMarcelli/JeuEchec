import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

// Single-file SQLite storage for profile and game history.
function resolveDbPath(): string {
  const explicitPath = process.env.ECHEC_DB_PATH?.trim();
  if (!explicitPath) {
    return path.join(process.cwd(), "data", "echec.db");
  }
  return path.isAbsolute(explicitPath) ? explicitPath : path.join(process.cwd(), explicitPath);
}

const DB_PATH = resolveDbPath();
mkdirSync(path.dirname(DB_PATH), { recursive: true });

const globalForDb = globalThis as unknown as { sqliteByPath?: Map<string, Database.Database> };
const globalForSchema = globalThis as unknown as { sqliteSchemaReadyByPath?: Set<string> };

if (!globalForDb.sqliteByPath) {
  globalForDb.sqliteByPath = new Map<string, Database.Database>();
}
if (!globalForSchema.sqliteSchemaReadyByPath) {
  globalForSchema.sqliteSchemaReadyByPath = new Set<string>();
}

export const db = globalForDb.sqliteByPath.get(DB_PATH) ?? new Database(DB_PATH);

if (!globalForDb.sqliteByPath.has(DB_PATH)) {
  db.pragma("busy_timeout = 5000");
  globalForDb.sqliteByPath.set(DB_PATH, db);
}

export function ensureSchema(): void {
  if (globalForSchema.sqliteSchemaReadyByPath?.has(DB_PATH)) {
    return;
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      passwordSalt TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId INTEGER NOT NULL,
      expiresAt TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL UNIQUE,
      initialElo INTEGER NOT NULL,
      currentElo INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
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
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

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

    CREATE INDEX IF NOT EXISTS idx_sessions_userId ON sessions(userId);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiresAt ON sessions(expiresAt);
    CREATE INDEX IF NOT EXISTS idx_user_games_userId_createdAt ON user_games(userId, createdAt DESC);
  `);
  globalForSchema.sqliteSchemaReadyByPath?.add(DB_PATH);
}

// Closes cached SQLite connections. Used by unit tests to release file locks.
export function closeDatabasesForTests(): void {
  for (const [dbPath, connection] of globalForDb.sqliteByPath ?? new Map<string, Database.Database>()) {
    try {
      connection.close();
    } catch {
      // Ignore close errors in test cleanup.
    }
    globalForDb.sqliteByPath?.delete(dbPath);
  }
  globalForSchema.sqliteSchemaReadyByPath?.clear();
}

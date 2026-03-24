import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";

export type DbProvider = "sqlite" | "postgres";

type QueryParams = Record<string, unknown> | unknown[] | undefined;

interface ExecuteResult {
  changes: number;
  lastInsertRowid?: number;
}

interface SqliteTableInfoRow {
  name: string;
}

function resolveDbPath(): string {
  const explicitPath = process.env.ECHEC_DB_PATH?.trim();
  if (!explicitPath) {
    return path.join(process.cwd(), "data", "echec.db");
  }
  return path.isAbsolute(explicitPath) ? explicitPath : path.join(process.cwd(), explicitPath);
}

function resolveProvider(): DbProvider {
  const explicit = (process.env.ECHEC_DB_PROVIDER ?? "").trim().toLowerCase();
  if (explicit === "postgres") {
    return "postgres";
  }
  if (explicit === "sqlite") {
    return "sqlite";
  }
  return process.env.DATABASE_URL ? "postgres" : "sqlite";
}

const DB_PATH = resolveDbPath();
const DB_PROVIDER = resolveProvider();

mkdirSync(path.dirname(DB_PATH), { recursive: true });

const globalForDb = globalThis as unknown as {
  sqliteByPath?: Map<string, Database.Database>;
  schemaReadyByKey?: Set<string>;
  pgPool?: Pool;
};

if (!globalForDb.sqliteByPath) {
  globalForDb.sqliteByPath = new Map<string, Database.Database>();
}
if (!globalForDb.schemaReadyByKey) {
  globalForDb.schemaReadyByKey = new Set<string>();
}

function getSchemaKey(): string {
  if (DB_PROVIDER === "postgres") {
    return `postgres:${process.env.DATABASE_URL ?? ""}`;
  }
  return `sqlite:${DB_PATH}`;
}

function getSqliteConnection(): Database.Database {
  const existing = globalForDb.sqliteByPath?.get(DB_PATH);
  if (existing) {
    return existing;
  }

  const connection = new Database(DB_PATH);
  connection.pragma("busy_timeout = 5000");
  globalForDb.sqliteByPath?.set(DB_PATH, connection);
  return connection;
}

function getPgPool(): Pool {
  const existing = globalForDb.pgPool;
  if (existing) {
    return existing;
  }

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is required when ECHEC_DB_PROVIDER=postgres");
  }

  const pool = new Pool({ connectionString });
  globalForDb.pgPool = pool;
  return pool;
}

function sanitizeSql(sql: string): string {
  return sql.replace(/::jsonb/gi, "").replace(/::timestamptz/gi, "").replace(/::timestamp/gi, "");
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  return value;
}

function compileNamed(sql: string, params: Record<string, unknown>, mode: DbProvider): { text: string; args: unknown[] } {
  const args: unknown[] = [];
  const text = sanitizeSql(sql).replace(/@([A-Za-z0-9_]+)/g, (_, key: string) => {
    args.push(normalizeValue(params[key]));
    if (mode === "postgres") {
      return `$${args.length}`;
    }
    return "?";
  });

  return { text, args };
}

function compilePositional(sql: string, params: unknown[], mode: DbProvider): { text: string; args: unknown[] } {
  if (mode === "postgres") {
    return { text: sanitizeSql(sql), args: params.map((value) => normalizeValue(value)) };
  }

  const text = sanitizeSql(sql).replace(/\$\d+/g, "?");
  return { text, args: params.map((value) => normalizeValue(value)) };
}

function compileQuery(sql: string, params?: QueryParams): { text: string; args: unknown[] } {
  if (!params) {
    return { text: sanitizeSql(sql), args: [] };
  }

  if (Array.isArray(params)) {
    return compilePositional(sql, params, DB_PROVIDER);
  }

  return compileNamed(sql, params, DB_PROVIDER);
}

function isReadQuery(sql: string): boolean {
  return /^\s*(select|with|pragma)\b/i.test(sql);
}

async function ensurePostgresSchema(): Promise<void> {
  const pool = getPgPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      passwordSalt TEXT NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expiresAt TIMESTAMPTZ NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      id BIGSERIAL PRIMARY KEY,
      userId BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      initialElo INTEGER NOT NULL,
      currentElo INTEGER NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_games (
      id BIGSERIAL PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      createdAt TIMESTAMPTZ NOT NULL,
      result TEXT NOT NULL,
      playerColor TEXT NOT NULL,
      botElo INTEGER NOT NULL,
      opening TEXT,
      pgn TEXT NOT NULL,
      moves TEXT NOT NULL,
      analysis TEXT NOT NULL,
      eloBefore INTEGER NOT NULL,
      eloAfter INTEGER NOT NULL,
      timeControl TEXT
    );

    CREATE TABLE IF NOT EXISTS live_games (
      id TEXT PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reconnectToken TEXT NOT NULL,
      status TEXT NOT NULL,
      playerColor TEXT NOT NULL,
      timeControl TEXT NOT NULL,
      fen TEXT NOT NULL,
      moves TEXT NOT NULL,
      clockWhiteMs INTEGER NOT NULL,
      clockBlackMs INTEGER NOT NULL,
      turn TEXT NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL,
      lastMoveAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analysis_reports (
      id BIGSERIAL PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gameId BIGINT,
      liveGameId TEXT,
      phase TEXT NOT NULL,
      payload TEXT NOT NULL,
      summary TEXT NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS training_plans (
      id BIGSERIAL PRIMARY KEY,
      userId BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      payload TEXT NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS puzzles (
      id TEXT PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sourceGameId BIGINT NOT NULL,
      sourcePly INTEGER NOT NULL,
      fen TEXT NOT NULL,
      sideToMove TEXT NOT NULL,
      bestMoveUci TEXT NOT NULL,
      themes TEXT NOT NULL,
      nextReviewAt TIMESTAMPTZ NOT NULL,
      intervalDays INTEGER NOT NULL,
      repetition INTEGER NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL,
      updatedAt TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS puzzle_attempts (
      id BIGSERIAL PRIMARY KEY,
      userId BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      puzzleId TEXT NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
      success INTEGER NOT NULL,
      playedMoveUci TEXT NOT NULL,
      createdAt TIMESTAMPTZ NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_userId ON sessions(userId);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiresAt ON sessions(expiresAt);
    CREATE INDEX IF NOT EXISTS idx_user_games_userId_createdAt ON user_games(userId, createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_games_userId_updatedAt ON live_games(userId, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_analysis_reports_userId_createdAt ON analysis_reports(userId, createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_puzzles_userId_nextReview ON puzzles(userId, nextReviewAt ASC);
    CREATE INDEX IF NOT EXISTS idx_puzzle_attempts_userId_createdAt ON puzzle_attempts(userId, createdAt DESC);
  `);
}

function ensureSqliteSchema(): void {
  const db = getSqliteConnection();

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
      timeControl TEXT,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_games (
      id TEXT PRIMARY KEY,
      userId INTEGER NOT NULL,
      reconnectToken TEXT NOT NULL,
      status TEXT NOT NULL,
      playerColor TEXT NOT NULL,
      timeControl TEXT NOT NULL,
      fen TEXT NOT NULL,
      moves TEXT NOT NULL,
      clockWhiteMs INTEGER NOT NULL,
      clockBlackMs INTEGER NOT NULL,
      turn TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      lastMoveAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      gameId INTEGER,
      liveGameId TEXT,
      phase TEXT NOT NULL,
      payload TEXT NOT NULL,
      summary TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS training_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS puzzles (
      id TEXT PRIMARY KEY,
      userId INTEGER NOT NULL,
      sourceGameId INTEGER NOT NULL,
      sourcePly INTEGER NOT NULL,
      fen TEXT NOT NULL,
      sideToMove TEXT NOT NULL,
      bestMoveUci TEXT NOT NULL,
      themes TEXT NOT NULL,
      nextReviewAt TEXT NOT NULL,
      intervalDays INTEGER NOT NULL,
      repetition INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS puzzle_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      puzzleId TEXT NOT NULL,
      success INTEGER NOT NULL,
      playedMoveUci TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(puzzleId) REFERENCES puzzles(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_userId ON sessions(userId);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiresAt ON sessions(expiresAt);
    CREATE INDEX IF NOT EXISTS idx_user_games_userId_createdAt ON user_games(userId, createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_games_userId_updatedAt ON live_games(userId, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_analysis_reports_userId_createdAt ON analysis_reports(userId, createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_puzzles_userId_nextReview ON puzzles(userId, nextReviewAt ASC);
    CREATE INDEX IF NOT EXISTS idx_puzzle_attempts_userId_createdAt ON puzzle_attempts(userId, createdAt DESC);
  `);

  ensureSqliteCompatibilityMigrations(db);
}

function getSqliteTableColumns(db: Database.Database, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as SqliteTableInfoRow[];
  return new Set(rows.map((row) => row.name));
}

function ensureSqliteColumn(db: Database.Database, tableName: string, columnName: string, sqlDefinition: string): void {
  const columns = getSqliteTableColumns(db, tableName);
  if (columns.has(columnName)) {
    return;
  }
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${sqlDefinition};`);
}

function ensureSqliteCompatibilityMigrations(db: Database.Database): void {
  // Older local databases were created before time controls and live sync columns.
  // We migrate in place to prevent runtime 500s on existing installs.
  ensureSqliteColumn(db, "user_games", "timeControl", "timeControl TEXT");

  ensureSqliteColumn(db, "live_games", "playerColor", "playerColor TEXT DEFAULT 'white'");
  ensureSqliteColumn(db, "live_games", "timeControl", "timeControl TEXT DEFAULT '{\"preset\":\"unlimited\",\"initialMs\":0,\"incrementMs\":0}'");
  ensureSqliteColumn(db, "live_games", "clockWhiteMs", "clockWhiteMs INTEGER DEFAULT 0");
  ensureSqliteColumn(db, "live_games", "clockBlackMs", "clockBlackMs INTEGER DEFAULT 0");
  ensureSqliteColumn(db, "live_games", "turn", "turn TEXT DEFAULT 'w'");
  ensureSqliteColumn(db, "live_games", "lastMoveAt", "lastMoveAt TEXT DEFAULT ''");

  ensureSqliteColumn(db, "analysis_reports", "liveGameId", "liveGameId TEXT");

  db.exec(`
    UPDATE live_games
    SET
      playerColor = COALESCE(playerColor, 'white'),
      timeControl = COALESCE(timeControl, '{"preset":"unlimited","initialMs":0,"incrementMs":0}'),
      clockWhiteMs = COALESCE(clockWhiteMs, 0),
      clockBlackMs = COALESCE(clockBlackMs, 0),
      turn = COALESCE(turn, 'w'),
      lastMoveAt = COALESCE(lastMoveAt, updatedAt, createdAt, '')
  `);
}

export function getDbProvider(): DbProvider {
  return DB_PROVIDER;
}

export async function ensureSchema(): Promise<void> {
  const schemaKey = getSchemaKey();
  if (globalForDb.schemaReadyByKey?.has(schemaKey)) {
    return;
  }

  if (DB_PROVIDER === "postgres") {
    await ensurePostgresSchema();
  } else {
    ensureSqliteSchema();
  }

  globalForDb.schemaReadyByKey?.add(schemaKey);
}

export async function queryAll<T>(sql: string, params?: QueryParams): Promise<T[]> {
  await ensureSchema();
  const compiled = compileQuery(sql, params);

  if (DB_PROVIDER === "postgres") {
    const pool = getPgPool();
    const result = await pool.query(compiled.text, compiled.args);
    return result.rows as T[];
  }

  const db = getSqliteConnection();
  if (!isReadQuery(compiled.text)) {
    db.prepare(compiled.text).run(...compiled.args);
    return [];
  }

  return db.prepare(compiled.text).all(...compiled.args) as T[];
}

export async function queryOne<T>(sql: string, params?: QueryParams): Promise<T | undefined> {
  const rows = await queryAll<T>(sql, params);
  return rows[0];
}

export async function execute(sql: string, params?: QueryParams): Promise<ExecuteResult> {
  await ensureSchema();
  const compiled = compileQuery(sql, params);

  if (DB_PROVIDER === "postgres") {
    const pool = getPgPool();
    const result = await pool.query(compiled.text, compiled.args);
    return {
      changes: result.rowCount ?? 0
    };
  }

  const db = getSqliteConnection();
  const result = db.prepare(compiled.text).run(...compiled.args);
  return {
    changes: result.changes,
    lastInsertRowid: Number(result.lastInsertRowid ?? 0)
  };
}

export async function closeDatabasesForTests(): Promise<void> {
  for (const [dbPath, connection] of globalForDb.sqliteByPath ?? new Map<string, Database.Database>()) {
    try {
      connection.close();
    } catch {
      // Ignore close errors in test cleanup.
    }
    globalForDb.sqliteByPath?.delete(dbPath);
  }

  if (globalForDb.pgPool) {
    try {
      await globalForDb.pgPool.end();
    } catch {
      // ignore
    }
    globalForDb.pgPool = undefined;
  }

  globalForDb.schemaReadyByKey?.clear();
}

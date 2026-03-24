import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";

describe("SQLite compatibility migrations", () => {
  let sandbox: DbSandbox;

  beforeEach(() => {
    sandbox = createDbSandbox();
  });

  afterEach(() => {
    return (async () => {
      try {
        const dbModule = await import("@/lib/db");
        await dbModule.closeDatabasesForTests();
      } catch {
        // no-op
      } finally {
        vi.resetModules();
        sandbox.cleanup();
      }
    })();
  });

  it("adds missing user_games.timeControl column on legacy sqlite schema", async () => {
    const legacyDb = new Database(sandbox.dbPath);
    legacyDb.exec(`
      CREATE TABLE user_games (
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
        eloAfter INTEGER NOT NULL
      );
    `);
    legacyDb.close();

    const dbModule = await import("@/lib/db");
    await dbModule.ensureSchema();

    const checkDb = new Database(sandbox.dbPath, { readonly: true });
    const columns = checkDb.prepare("PRAGMA table_info(user_games)").all() as Array<{ name: string }>;
    checkDb.close();

    expect(columns.some((column) => column.name === "timeControl")).toBe(true);
  });
});


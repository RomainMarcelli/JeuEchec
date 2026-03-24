import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export interface DbSandbox {
  dbPath: string;
  cleanup: () => void;
}

export function createDbSandbox(): DbSandbox {
  const dir = mkdtempSync(path.join(tmpdir(), "echec-pro-tests-"));
  const dbPath = path.join(dir, "echec-test.sqlite");
  process.env.ECHEC_DB_PATH = dbPath;

  return {
    dbPath,
    cleanup: () => {
      delete process.env.ECHEC_DB_PATH;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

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
      // Windows can keep short-lived file handles on sqlite files after test teardown.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          rmSync(dir, { recursive: true, force: true });
          break;
        } catch (error) {
          const maybe = error as NodeJS.ErrnoException;
          const retryable = maybe.code === "ENOTEMPTY" || maybe.code === "EBUSY" || maybe.code === "EPERM";
          if (!retryable || attempt === 4) {
            throw error;
          }
        }
      }
    }
  };
}

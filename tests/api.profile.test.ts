import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";

async function createAuthCookie(): Promise<string> {
  const authRoute = await import("@/app/api/auth/register/route");
  const request = new NextRequest(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "player_test",
        email: "player@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

describe("API /api/profile", () => {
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

  it("initialise le profil par defaut via GET", async () => {
    const route = await import("@/app/api/profile/route");
    const cookie = await createAuthCookie();
    const request = new NextRequest(
      new Request("http://localhost/api/profile", {
        headers: { cookie }
      })
    );
    const response = await route.GET(request);
    const body = (await response.json()) as { initialElo: number; currentElo: number };

    expect(response.status).toBe(200);
    expect(body.initialElo).toBe(600);
    expect(body.currentElo).toBe(600);
  });

  it("met a jour les valeurs via POST", async () => {
    const route = await import("@/app/api/profile/route");
    const cookie = await createAuthCookie();

    const request = new NextRequest(
      new Request("http://localhost/api/profile", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ initialElo: 1450, currentElo: 1475 })
      })
    );

    const response = await route.POST(request);
    const body = (await response.json()) as { initialElo: number; currentElo: number };

    expect(response.status).toBe(200);
    expect(body.initialElo).toBe(1450);
    expect(body.currentElo).toBe(1475);
  });
});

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
        username: "reg_live",
        email: "reg.live@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function createLiveGame(cookie: string): Promise<{ id: string }> {
  const gamesRoute = await import("@/app/api/v1/games/route");
  const createRequest = new NextRequest(
    new Request("http://localhost/api/v1/games", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        playerColor: "white",
        timeControl: { preset: "unlimited", initialMs: 0, incrementMs: 0 }
      })
    })
  );

  const createResponse = await gamesRoute.POST(createRequest);
  const createBody = (await createResponse.json()) as { game: { id: string } };
  expect(createResponse.status).toBe(200);
  return createBody.game;
}

describe("non-regression /api/v1/games live session", () => {
  let sandbox: DbSandbox;

  beforeEach(() => {
    sandbox = createDbSandbox();
    process.env.ECHEC_DB_PROVIDER = "sqlite";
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

  it("retourne legal=false (200) pour un coup impossible au lieu de 500", async () => {
    const cookie = await createAuthCookie();
    const game = await createLiveGame(cookie);
    const moveRoute = await import("@/app/api/v1/games/[gameId]/move/route");

    const request = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/move`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ moveUci: "a7a5" })
      })
    );

    const response = await moveRoute.POST(request, { params: Promise.resolve({ gameId: game.id }) });
    const body = (await response.json()) as { legal: boolean; appliedMoveUci: string | null; game: { moves: string[] } };

    expect(response.status).toBe(200);
    expect(body.legal).toBe(false);
    expect(body.appliedMoveUci).toBeNull();
    expect(body.game.moves).toEqual([]);
  });

  it("retourne legal=false (200) pour une UCI invalide mais de longueur >= 4", async () => {
    const cookie = await createAuthCookie();
    const game = await createLiveGame(cookie);
    const moveRoute = await import("@/app/api/v1/games/[gameId]/move/route");

    const request = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/move`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ moveUci: "xxxx" })
      })
    );

    const response = await moveRoute.POST(request, { params: Promise.resolve({ gameId: game.id }) });
    const body = (await response.json()) as { legal: boolean; game: { moves: string[] } };

    expect(response.status).toBe(200);
    expect(body.legal).toBe(false);
    expect(body.game.moves).toEqual([]);
  });

  it("retourne 409 quand la partie n'est plus active", async () => {
    const cookie = await createAuthCookie();
    const game = await createLiveGame(cookie);
    const db = await import("@/lib/db");
    const moveRoute = await import("@/app/api/v1/games/[gameId]/move/route");

    await db.execute(
      `
      UPDATE live_games
      SET status = @status
      WHERE id = @id
    `,
      {
        id: game.id,
        status: "finished"
      }
    );

    const request = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/move`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ moveUci: "e2e4" })
      })
    );

    const response = await moveRoute.POST(request, { params: Promise.resolve({ gameId: game.id }) });
    const body = (await response.json()) as { message?: string };

    expect(response.status).toBe(409);
    expect(body.message ?? "").toContain("plus active");
  });
});


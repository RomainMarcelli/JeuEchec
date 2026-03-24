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
        username: "v1_games",
        email: "v1.games@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function createLiveGame(cookie: string): Promise<{ id: string; reconnectToken: string }> {
  const gamesRoute = await import("@/app/api/v1/games/route");
  const createRequest = new NextRequest(
    new Request("http://localhost/api/v1/games", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        playerColor: "white",
        timeControl: { preset: "blitz", initialMs: 180000, incrementMs: 2000 }
      })
    })
  );

  const createResponse = await gamesRoute.POST(createRequest);
  const createBody = (await createResponse.json()) as { game: { id: string; reconnectToken: string } };
  expect(createResponse.status).toBe(200);
  return createBody.game;
}

describe("API /api/v1/games", () => {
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

  it("cree une partie live puis applique un coup", async () => {
    const cookie = await createAuthCookie();
    const createBody = await createLiveGame(cookie);
    expect(createBody.id).toBeTruthy();

    const moveRoute = await import("@/app/api/v1/games/[gameId]/move/route");

    const moveRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${createBody.id}/move`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          moveUci: "e2e4",
          spentMs: 500
        })
      })
    );

    const moveResponse = await moveRoute.POST(moveRequest, { params: Promise.resolve({ gameId: createBody.id }) });
    const moveBody = (await moveResponse.json()) as {
      legal: boolean;
      game: { turn: "w" | "b"; moves: string[] };
    };

    expect(moveResponse.status).toBe(200);
    expect(moveBody.legal).toBe(true);
    expect(moveBody.game.turn).toBe("b");
    expect(moveBody.game.moves).toContain("e2e4");
  });

  it("cree une partie en temps illimite par defaut", async () => {
    const gamesRoute = await import("@/app/api/v1/games/route");
    const cookie = await createAuthCookie();

    const createRequest = new NextRequest(
      new Request("http://localhost/api/v1/games", {
        method: "POST",
        headers: { cookie }
      })
    );

    const createResponse = await gamesRoute.POST(createRequest);
    const createBody = (await createResponse.json()) as { game: { timeControl: { preset: string }; clockWhiteMs: number; clockBlackMs: number } };

    expect(createResponse.status).toBe(200);
    expect(createBody.game.timeControl.preset).toBe("unlimited");
    expect(createBody.game.clockWhiteMs).toBe(0);
    expect(createBody.game.clockBlackMs).toBe(0);
  });

  it("cree une partie avec temps personnalise", async () => {
    const gamesRoute = await import("@/app/api/v1/games/route");
    const cookie = await createAuthCookie();

    const createRequest = new NextRequest(
      new Request("http://localhost/api/v1/games", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          playerColor: "black",
          timeControl: { preset: "custom", initialMs: 420000, incrementMs: 3000 }
        })
      })
    );

    const createResponse = await gamesRoute.POST(createRequest);
    const createBody = (await createResponse.json()) as {
      game: { playerColor: "white" | "black"; timeControl: { preset: string; initialMs: number; incrementMs: number } };
    };

    expect(createResponse.status).toBe(200);
    expect(createBody.game.playerColor).toBe("black");
    expect(createBody.game.timeControl).toEqual({ preset: "custom", initialMs: 420000, incrementMs: 3000 });
  });

  it("ignore spentMs client et applique le temps serveur", async () => {
    const cookie = await createAuthCookie();
    const game = await createLiveGame(cookie);
    const db = await import("@/lib/db");

    const fourSecondsAgo = new Date(Date.now() - 4_000).toISOString();
    await db.execute(
      `
      UPDATE live_games
      SET lastMoveAt = @lastMoveAt
      WHERE id = @id
    `,
      {
        id: game.id,
        lastMoveAt: fourSecondsAgo
      }
    );

    const moveRoute = await import("@/app/api/v1/games/[gameId]/move/route");
    const moveRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/move`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          moveUci: "e2e4",
          spentMs: 0
        })
      })
    );

    const moveResponse = await moveRoute.POST(moveRequest, { params: Promise.resolve({ gameId: game.id }) });
    const moveBody = (await moveResponse.json()) as {
      legal: boolean;
      game: { clockWhiteMs: number; turn: "w" | "b" };
    };

    expect(moveResponse.status).toBe(200);
    expect(moveBody.legal).toBe(true);
    expect(moveBody.game.turn).toBe("b");
    expect(moveBody.game.clockWhiteMs).toBeLessThan(179_500);
    expect(moveBody.game.clockWhiteMs).toBeGreaterThan(170_000);
  });

  it("retourne un tick clock serveur et cloture au timeout", async () => {
    const cookie = await createAuthCookie();
    const game = await createLiveGame(cookie);
    const db = await import("@/lib/db");
    const clockRoute = await import("@/app/api/v1/games/[gameId]/clock/route");

    await db.execute(
      `
      UPDATE live_games
      SET lastMoveAt = @lastMoveAt
      WHERE id = @id
    `,
      {
        id: game.id,
        lastMoveAt: new Date(Date.now() - 3_500).toISOString()
      }
    );

    const tickRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/clock`, {
        headers: { cookie }
      })
    );

    const tickResponse = await clockRoute.GET(tickRequest, { params: Promise.resolve({ gameId: game.id }) });
    const tickBody = (await tickResponse.json()) as { game: { clockWhiteMs: number; status: string } };

    expect(tickResponse.status).toBe(200);
    expect(tickBody.game.status).toBe("active");
    expect(tickBody.game.clockWhiteMs).toBeLessThan(177_000);
    expect(tickBody.game.clockWhiteMs).toBeGreaterThan(170_000);

    await db.execute(
      `
      UPDATE live_games
      SET lastMoveAt = @lastMoveAt
      WHERE id = @id
    `,
      {
        id: game.id,
        lastMoveAt: new Date(Date.now() - 240_000).toISOString()
      }
    );

    const timeoutRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${game.id}/clock`, {
        headers: { cookie }
      })
    );

    const timeoutResponse = await clockRoute.GET(timeoutRequest, { params: Promise.resolve({ gameId: game.id }) });
    const timeoutBody = (await timeoutResponse.json()) as { game: { clockWhiteMs: number; status: string } };

    expect(timeoutResponse.status).toBe(200);
    expect(timeoutBody.game.clockWhiteMs).toBe(0);
    expect(timeoutBody.game.status).toBe("finished");
  });
});

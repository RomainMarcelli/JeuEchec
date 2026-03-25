import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";
import { TimeControl } from "@/lib/types";

async function createAuthCookie(): Promise<string> {
  const authRoute = await import("@/app/api/auth/register/route");
  const request = new NextRequest(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "contract_v1",
        email: "contract.v1@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

function expectTimeControlShape(timeControl: unknown): asserts timeControl is TimeControl {
  expect(timeControl).toEqual(
    expect.objectContaining({
      preset: expect.any(String),
      initialMs: expect.any(Number),
      incrementMs: expect.any(Number)
    })
  );
}

function expectLiveGameShape(game: unknown): asserts game is {
  id: string;
  reconnectToken: string;
  status: "active" | "finished" | "aborted";
  playerColor: "white" | "black";
  timeControl: TimeControl;
  fen: string;
  moves: string[];
  clockWhiteMs: number;
  clockBlackMs: number;
  turn: "w" | "b";
  lastMoveAt: string;
  createdAt: string;
  updatedAt: string;
} {
  expect(game).toEqual(
    expect.objectContaining({
      id: expect.any(String),
      reconnectToken: expect.any(String),
      status: expect.any(String),
      playerColor: expect.any(String),
      timeControl: expect.any(Object),
      fen: expect.any(String),
      moves: expect.any(Array),
      clockWhiteMs: expect.any(Number),
      clockBlackMs: expect.any(Number),
      turn: expect.any(String),
      lastMoveAt: expect.any(String),
      createdAt: expect.any(String),
      updatedAt: expect.any(String)
    })
  );
  expect(["active", "finished", "aborted"]).toContain((game as { status: string }).status);
  expect(["white", "black"]).toContain((game as { playerColor: string }).playerColor);
  expect(["w", "b"]).toContain((game as { turn: string }).turn);
  expectTimeControlShape((game as { timeControl: unknown }).timeControl);
}

describe("API contracts /api/v1/games/*", () => {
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

  it("respecte le contrat de creation de partie live", async () => {
    const cookie = await createAuthCookie();
    const gamesRoute = await import("@/app/api/v1/games/route");

    const request = new NextRequest(
      new Request("http://localhost/api/v1/games", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          playerColor: "black",
          timeControl: { preset: "rapid", initialMs: 600000, incrementMs: 0 }
        })
      })
    );

    const response = await gamesRoute.POST(request);
    const body = (await response.json()) as { game: unknown };

    expect(response.status).toBe(200);
    expectLiveGameShape(body.game);
  });

  it("respecte le contrat reconnect + clock", async () => {
    const cookie = await createAuthCookie();
    const gamesRoute = await import("@/app/api/v1/games/route");

    const createRequest = new NextRequest(
      new Request("http://localhost/api/v1/games", {
        method: "POST",
        headers: { cookie }
      })
    );
    const createResponse = await gamesRoute.POST(createRequest);
    const createBody = (await createResponse.json()) as { game: { id: string; reconnectToken: string } };

    const reconnectRoute = await import("@/app/api/v1/games/[gameId]/reconnect/route");
    const reconnectRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${createBody.game.id}/reconnect`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ reconnectToken: createBody.game.reconnectToken })
      })
    );
    const reconnectResponse = await reconnectRoute.POST(reconnectRequest, { params: Promise.resolve({ gameId: createBody.game.id }) });
    const reconnectBody = (await reconnectResponse.json()) as { game: unknown };

    expect(reconnectResponse.status).toBe(200);
    expectLiveGameShape(reconnectBody.game);

    const clockRoute = await import("@/app/api/v1/games/[gameId]/clock/route");
    const clockRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${createBody.game.id}/clock`, {
        headers: { cookie }
      })
    );
    const clockResponse = await clockRoute.GET(clockRequest, { params: Promise.resolve({ gameId: createBody.game.id }) });
    const clockBody = (await clockResponse.json()) as { game: unknown; serverNow: unknown };

    expect(clockResponse.status).toBe(200);
    expectLiveGameShape(clockBody.game);
    expect(typeof clockBody.serverNow).toBe("string");
  });

  it("retourne 403 sur token reconnect invalide", async () => {
    const cookie = await createAuthCookie();
    const gamesRoute = await import("@/app/api/v1/games/route");

    const createRequest = new NextRequest(
      new Request("http://localhost/api/v1/games", {
        method: "POST",
        headers: { cookie }
      })
    );
    const createResponse = await gamesRoute.POST(createRequest);
    const createBody = (await createResponse.json()) as { game: { id: string } };

    const reconnectRoute = await import("@/app/api/v1/games/[gameId]/reconnect/route");
    const reconnectRequest = new NextRequest(
      new Request(`http://localhost/api/v1/games/${createBody.game.id}/reconnect`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ reconnectToken: "bad-token" })
      })
    );

    const reconnectResponse = await reconnectRoute.POST(reconnectRequest, { params: Promise.resolve({ gameId: createBody.game.id }) });
    expect(reconnectResponse.status).toBe(403);
  });
});


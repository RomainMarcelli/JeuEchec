import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";
import { MoveAnalysis } from "@/lib/types";

const analysisRow: MoveAnalysis = {
  ply: 1,
  side: "w",
  moveSan: "e4",
  moveUci: "e2e4",
  bestMoveUci: "e2e4",
  quality: "best",
  bestEval: 20,
  playedEval: 20,
  evalWhite: 20,
  delta: 0,
  pv: ["e2e4", "e7e5"],
  suggestion: "Ligne recommandee: e2e4 e7e5",
  fenBefore: "start",
  fenAfter: "after"
};

async function createAuthCookie(): Promise<string> {
  const authRoute = await import("@/app/api/auth/register/route");
  const request = new NextRequest(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "player_games",
        email: "games@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

describe("API /api/games", () => {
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

  it("enregistre une partie et met a jour l'ELO du profil", async () => {
    const route = await import("@/app/api/games/route");
    const cookie = await createAuthCookie();

    const request = new NextRequest(
      new Request("http://localhost/api/games", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          result: "win",
          botElo: 600,
          playerColor: "white",
          opening: "Italienne",
          pgn: "1. e4 e5",
          moves: ["e2e4", "e7e5"],
          analysis: [analysisRow]
        })
      })
    );

    const response = await route.POST(request);
    const body = (await response.json()) as {
      profile: { currentElo: number };
      game: { moves: string[]; analysis: MoveAnalysis[] };
    };

    expect(response.status).toBe(200);
    expect(body.profile.currentElo).toBe(603);
    expect(body.game.moves).toEqual(["e2e4", "e7e5"]);
    expect(body.game.analysis).toHaveLength(1);
  });

  it("retourne les parties en GET et reinitialise avec DELETE", async () => {
    const route = await import("@/app/api/games/route");
    const cookie = await createAuthCookie();

    const postRequest = new NextRequest(
      new Request("http://localhost/api/games", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          result: "draw",
          botElo: 650,
          playerColor: "white",
          opening: "Sicilienne",
          pgn: "1. e4 c5",
          moves: ["e2e4", "c7c5"],
          analysis: [analysisRow]
        })
      })
    );
    await route.POST(postRequest);

    const getRequest = new NextRequest(
      new Request("http://localhost/api/games", {
        headers: { cookie }
      })
    );
    const getResponse = await route.GET(getRequest);
    const games = (await getResponse.json()) as Array<{ moves: string[]; analysis: MoveAnalysis[] }>;
    expect(getResponse.status).toBe(200);
    expect(games).toHaveLength(1);
    expect(Array.isArray(games[0].moves)).toBe(true);
    expect(Array.isArray(games[0].analysis)).toBe(true);

    const deleteRequest = new NextRequest(
      new Request("http://localhost/api/games", {
        method: "DELETE",
        headers: { cookie }
      })
    );
    const deleteResponse = await route.DELETE(deleteRequest);
    const deleteBody = (await deleteResponse.json()) as { ok: boolean; deleted: number };
    expect(deleteResponse.status).toBe(200);
    expect(deleteBody.ok).toBe(true);
    expect(deleteBody.deleted).toBe(1);

    const afterDeleteResponse = await route.GET(getRequest);
    const afterDeleteGames = (await afterDeleteResponse.json()) as unknown[];
    expect(afterDeleteGames).toHaveLength(0);
  });

  it("reste robuste quand un historique contient du JSON invalide", async () => {
    const route = await import("@/app/api/games/route");
    const dbModule = await import("@/lib/db");
    const cookie = await createAuthCookie();

    const meRequest = new NextRequest(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie }
      })
    );
    const meRoute = await import("@/app/api/auth/me/route");
    const meResponse = await meRoute.GET(meRequest);
    const meBody = (await meResponse.json()) as { user: { id: number } };
    expect(meResponse.status).toBe(200);

    await dbModule.execute(
      `
        INSERT INTO user_games (
          userId, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter, timeControl
        ) VALUES (
          @userId, @createdAt, @result, @playerColor, @botElo, @opening, @pgn, @moves, @analysis, @eloBefore, @eloAfter, @timeControl
        )
      `,
      {
        userId: meBody.user.id,
        createdAt: new Date().toISOString(),
        result: "draw",
        playerColor: "white",
        botElo: 600,
        opening: null,
        pgn: "1. e4 e5",
        moves: "not-json",
        analysis: "not-json",
        eloBefore: 600,
        eloAfter: 601,
        timeControl: "not-json"
      }
    );

    const getRequest = new NextRequest(
      new Request("http://localhost/api/games", {
        headers: { cookie }
      })
    );
    const getResponse = await route.GET(getRequest);
    const games = (await getResponse.json()) as Array<{ moves: string[]; analysis: MoveAnalysis[]; timeControl: unknown }>;

    expect(getResponse.status).toBe(200);
    expect(games).toHaveLength(1);
    expect(games[0].moves).toEqual([]);
    expect(games[0].analysis).toEqual([]);
    expect(games[0].timeControl).toBeNull();
  });
});

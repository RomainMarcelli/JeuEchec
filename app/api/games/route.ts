import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryAll, queryOne } from "@/lib/db";
import { applyEloResult } from "@/lib/elo";
import { GameResult, MoveAnalysis, TimeControl } from "@/lib/types";

export const runtime = "nodejs";

interface SaveGamePayload {
  result: GameResult;
  botElo: number;
  playerColor?: "white" | "black";
  opening?: string | null;
  pgn: string;
  moves: string[];
  analysis: MoveAnalysis[];
  timeControl?: TimeControl;
}

function parseJsonOrFallback<T>(value: string | null | undefined, fallback: T): T {
  if (!value) {
    return fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

// Ensure each authenticated user owns a persistent profile row before saving games.
async function getOrCreateProfile(userId: number) {
  const existing = await queryOne<{ id: number; initialElo: number; currentElo: number }>(
    "SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId",
    { userId }
  );

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  await execute(
    `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
    `,
    {
      userId,
      initialElo: 600,
      currentElo: 600,
      createdAt: now,
      updatedAt: now
    }
  );

  const created = await queryOne<{ id: number; initialElo: number; currentElo: number }>(
    "SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId",
    { userId }
  );

  if (!created) {
    throw new Error("Impossible de creer le profil utilisateur.");
  }

  return created;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const games = await queryAll<{
      id: number;
      createdAt: string;
      result: GameResult;
      playerColor: string;
      botElo: number;
      opening: string | null;
      pgn: string;
      moves: string;
      analysis: string;
      eloBefore: number;
      eloAfter: number;
      timeControl: string | null;
    }>(
      `
        SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter, timeControl
        FROM user_games
        WHERE userId = @userId
        ORDER BY createdAt DESC
        LIMIT 40
      `,
      { userId: user.id }
    );

    const normalized = games.map((game) => ({
      ...game,
      moves: parseJsonOrFallback<string[]>(game.moves, []),
      analysis: parseJsonOrFallback<MoveAnalysis[]>(game.analysis, []),
      timeControl: parseJsonOrFallback<TimeControl | null>(game.timeControl, null)
    }));

    return NextResponse.json(normalized);
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de charger les parties.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const body = (await request.json()) as SaveGamePayload;
    if (!body.result || !body.pgn) {
      return NextResponse.json({ message: "Payload invalide." }, { status: 400 });
    }

    const profile = await getOrCreateProfile(user.id);
    const eloBefore = profile.currentElo;
    const eloAfter = applyEloResult(eloBefore, body.result);
    const now = new Date().toISOString();

    await execute(
      `
        INSERT INTO user_games (
          userId, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter, timeControl
        )
        VALUES (@userId, @createdAt, @result, @playerColor, @botElo, @opening, @pgn, @moves, @analysis, @eloBefore, @eloAfter, @timeControl)
      `,
      {
        userId: user.id,
        createdAt: now,
        result: body.result,
        playerColor: body.playerColor ?? "white",
        botElo: eloBefore,
        opening: body.opening ?? null,
        pgn: body.pgn,
        moves: JSON.stringify(body.moves ?? []),
        analysis: JSON.stringify(body.analysis ?? []),
        eloBefore,
        eloAfter,
        timeControl: body.timeControl ? JSON.stringify(body.timeControl) : null
      }
    );

    await execute("UPDATE user_profiles SET currentElo = @currentElo, updatedAt = @updatedAt WHERE userId = @userId", {
      userId: user.id,
      currentElo: eloAfter,
      updatedAt: now
    });

    const game = await queryOne<{
      id: number;
      createdAt: string;
      result: GameResult;
      playerColor: string;
      botElo: number;
      opening: string | null;
      pgn: string;
      moves: string;
      analysis: string;
      eloBefore: number;
      eloAfter: number;
      timeControl: string | null;
    }>(
      `
        SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter, timeControl
        FROM user_games
        WHERE userId = @userId
        ORDER BY createdAt DESC, id DESC
        LIMIT 1
      `,
      { userId: user.id }
    );

    const updatedProfile = await queryOne<{
      id: number;
      initialElo: number;
      currentElo: number;
    }>("SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId", { userId: user.id });

    if (!game || !updatedProfile) {
      throw new Error("Impossible de recuperer les donnees de partie sauvegardee.");
    }

    return NextResponse.json({
      game: {
        ...game,
        moves: parseJsonOrFallback<string[]>(game.moves, []),
        analysis: parseJsonOrFallback<MoveAnalysis[]>(game.analysis, []),
        timeControl: parseJsonOrFallback<TimeControl | null>(game.timeControl, null)
      },
      profile: updatedProfile
    });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de sauvegarder la partie.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const deleted = await execute("DELETE FROM user_games WHERE userId = @userId", { userId: user.id });
    return NextResponse.json({ ok: true, deleted: deleted.changes });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de reinitialiser les parties.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

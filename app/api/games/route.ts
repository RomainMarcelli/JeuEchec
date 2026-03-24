import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { db, ensureSchema } from "@/lib/db";
import { applyEloResult } from "@/lib/elo";
import { GameResult, MoveAnalysis } from "@/lib/types";

export const runtime = "nodejs";

interface SaveGamePayload {
  result: GameResult;
  botElo: number;
  playerColor?: "white" | "black";
  opening?: string | null;
  pgn: string;
  moves: string[];
  analysis: MoveAnalysis[];
}

// Ensure each authenticated user owns a persistent profile row before saving games.
function getOrCreateProfile(userId: number) {
  ensureSchema();

  const existing = db
    .prepare("SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId")
    .get({ userId }) as { id: number; initialElo: number; currentElo: number } | undefined;

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const insert = db
    .prepare(
      `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
    `
    )
    .run({
      userId,
      initialElo: 1200,
      currentElo: 1200,
      createdAt: now,
      updatedAt: now
    });

  return {
    id: Number(insert.lastInsertRowid),
    initialElo: 1200,
    currentElo: 1200
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    ensureSchema();

    const games = db
      .prepare(
        `
          SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
          FROM user_games
          WHERE userId = @userId
          ORDER BY datetime(createdAt) DESC
          LIMIT 40
        `
      )
      .all({ userId: user.id }) as Array<{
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
    }>;

    const normalized = games.map((game) => ({
      ...game,
      moves: JSON.parse(game.moves),
      analysis: JSON.parse(game.analysis)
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
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    ensureSchema();

    const body = (await request.json()) as SaveGamePayload;
    if (!body.result || !body.pgn) {
      return NextResponse.json({ message: "Payload invalide." }, { status: 400 });
    }

    const profile = getOrCreateProfile(user.id);
    const eloBefore = profile.currentElo;
    const eloAfter = applyEloResult(eloBefore, body.result);
    const now = new Date().toISOString();

    const insert = db.prepare(
      `
        INSERT INTO user_games (
          userId, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
        )
        VALUES (@userId, @createdAt, @result, @playerColor, @botElo, @opening, @pgn, @moves, @analysis, @eloBefore, @eloAfter)
      `
    );

    const insertResult = insert.run({
      userId: user.id,
      createdAt: now,
      result: body.result,
      playerColor: body.playerColor ?? "white",
      botElo: Number(body.botElo) || 1200,
      opening: body.opening ?? null,
      pgn: body.pgn,
      moves: JSON.stringify(body.moves ?? []),
      analysis: JSON.stringify(body.analysis ?? []),
      eloBefore,
      eloAfter
    });

    db.prepare("UPDATE user_profiles SET currentElo = @currentElo, updatedAt = @updatedAt WHERE userId = @userId").run({
      userId: user.id,
      currentElo: eloAfter,
      updatedAt: now
    });

    const game = db
      .prepare(
        `
          SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
          FROM user_games
          WHERE id = @id AND userId = @userId
        `
      )
      .get({ id: insertResult.lastInsertRowid, userId: user.id }) as {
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
    };

    const updatedProfile = db
      .prepare("SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId")
      .get({ userId: user.id }) as {
      id: number;
      initialElo: number;
      currentElo: number;
    };

    return NextResponse.json({
      game: {
        ...game,
        moves: JSON.parse(game.moves),
        analysis: JSON.parse(game.analysis)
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
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    ensureSchema();

    const deleted = db.prepare("DELETE FROM user_games WHERE userId = @userId").run({ userId: user.id }).changes;
    return NextResponse.json({ ok: true, deleted });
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

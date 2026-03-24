import { NextRequest, NextResponse } from "next/server";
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

// Ensure profile row exists before inserting game rows.
function getOrCreateProfile() {
  ensureSchema();

  const existing = db
    .prepare("SELECT id, initialElo, currentElo FROM profile WHERE id = 1")
    .get() as { id: number; initialElo: number; currentElo: number } | undefined;

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  db.prepare(
    `
      INSERT INTO profile (id, initialElo, currentElo, createdAt, updatedAt)
      VALUES (1, @initialElo, @currentElo, @createdAt, @updatedAt)
    `
  ).run({
    initialElo: 1200,
    currentElo: 1200,
    createdAt: now,
    updatedAt: now
  });

  return { id: 1, initialElo: 1200, currentElo: 1200 };
}

export async function GET() {
  try {
    ensureSchema();

    const games = db
      .prepare(
        `
          SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
          FROM games
          ORDER BY datetime(createdAt) DESC
          LIMIT 20
        `
      )
      .all() as Array<{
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
    ensureSchema();

    const body = (await request.json()) as SaveGamePayload;
    if (!body.result || !body.pgn) {
      return NextResponse.json({ message: "Payload invalide." }, { status: 400 });
    }

    const profile = getOrCreateProfile();
    const eloBefore = profile.currentElo;
    const eloAfter = applyEloResult(eloBefore, body.result);
    const now = new Date().toISOString();

    const insert = db.prepare(
      `
        INSERT INTO games (
          createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter, profileId
        )
        VALUES (@createdAt, @result, @playerColor, @botElo, @opening, @pgn, @moves, @analysis, @eloBefore, @eloAfter, @profileId)
      `
    );

    const insertResult = insert.run({
      createdAt: now,
      result: body.result,
      playerColor: body.playerColor ?? "white",
      botElo: Number(body.botElo) || 1200,
      opening: body.opening ?? null,
      pgn: body.pgn,
      moves: JSON.stringify(body.moves ?? []),
      analysis: JSON.stringify(body.analysis ?? []),
      eloBefore,
      eloAfter,
      profileId: profile.id
    });

    db.prepare("UPDATE profile SET currentElo = @currentElo, updatedAt = @updatedAt WHERE id = 1").run({
      currentElo: eloAfter,
      updatedAt: now
    });

    const game = db
      .prepare(
        `
          SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
          FROM games
          WHERE id = @id
        `
      )
      .get({ id: insertResult.lastInsertRowid }) as {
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
      .prepare("SELECT id, initialElo, currentElo FROM profile WHERE id = 1")
      .get() as {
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

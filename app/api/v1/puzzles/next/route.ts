import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryAll, queryOne } from "@/lib/db";
import { buildPuzzlesFromHistory } from "@/lib/chess/training";
import { PuzzlePayload, StoredGame } from "@/lib/types";

export const runtime = "nodejs";

async function loadHistory(userId: number): Promise<StoredGame[]> {
  const rows = await queryAll<{
    id: number;
    createdAt: string;
    result: "win" | "loss" | "draw";
    playerColor: string;
    botElo: number;
    opening: string | null;
    pgn: string;
    moves: string;
    analysis: string;
    eloBefore: number;
    eloAfter: number;
  }>(
    `
      SELECT id, createdAt, result, playerColor, botElo, opening, pgn, moves, analysis, eloBefore, eloAfter
      FROM user_games
      WHERE userId = @userId
      ORDER BY createdAt DESC
      LIMIT 200
    `,
    { userId }
  );

  return rows.map((row) => ({
    ...row,
    moves: JSON.parse(row.moves),
    analysis: JSON.parse(row.analysis)
  }));
}

async function persistPuzzle(userId: number, puzzle: PuzzlePayload): Promise<void> {
  const now = new Date().toISOString();

  const updated = await execute(
    `
      UPDATE puzzles
      SET sourceGameId = @sourceGameId,
          sourcePly = @sourcePly,
          fen = @fen,
          sideToMove = @sideToMove,
          bestMoveUci = @bestMoveUci,
          themes = @themes,
          nextReviewAt = @nextReviewAt,
          intervalDays = @intervalDays,
          repetition = @repetition,
          updatedAt = @updatedAt
      WHERE id = @id AND userId = @userId
    `,
    {
      ...puzzle,
      userId,
      themes: JSON.stringify(puzzle.themes),
      updatedAt: now
    }
  );

  if (updated.changes === 0) {
    await execute(
      `
        INSERT INTO puzzles (
          id, userId, sourceGameId, sourcePly, fen, sideToMove, bestMoveUci, themes, nextReviewAt, intervalDays, repetition, createdAt, updatedAt
        ) VALUES (
          @id, @userId, @sourceGameId, @sourcePly, @fen, @sideToMove, @bestMoveUci, @themes, @nextReviewAt, @intervalDays, @repetition, @createdAt, @updatedAt
        )
      `,
      {
        ...puzzle,
        userId,
        themes: JSON.stringify(puzzle.themes),
        createdAt: now,
        updatedAt: now
      }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const nowIso = new Date().toISOString();

    const existing = await queryOne<{
      id: string;
      sourceGameId: number;
      sourcePly: number;
      fen: string;
      sideToMove: "w" | "b";
      bestMoveUci: string;
      themes: string;
      nextReviewAt: string;
      intervalDays: number;
      repetition: number;
    }>(
      `
        SELECT id, sourceGameId, sourcePly, fen, sideToMove, bestMoveUci, themes, nextReviewAt, intervalDays, repetition
        FROM puzzles
        WHERE userId = @userId AND nextReviewAt <= @now
        ORDER BY nextReviewAt ASC
        LIMIT 1
      `,
      {
        userId: user.id,
        now: nowIso
      }
    );

    if (existing) {
      return NextResponse.json({
        puzzle: {
          ...existing,
          themes: JSON.parse(existing.themes)
        }
      });
    }

    const history = await loadHistory(user.id);
    const generated = buildPuzzlesFromHistory(history, 20);

    if (!generated.length) {
      return NextResponse.json({ puzzle: null, message: "Aucun puzzle disponible." });
    }

    for (const puzzle of generated) {
      await persistPuzzle(user.id, puzzle);
    }

    return NextResponse.json({ puzzle: generated[0] });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de charger un puzzle.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

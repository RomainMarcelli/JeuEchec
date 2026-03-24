import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { updatePuzzleReviewSchedule } from "@/lib/chess/training";
import { PuzzlePayload } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ puzzleId: string }> }) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const { puzzleId } = await params;

    const body = (await request.json()) as {
      success?: boolean;
      playedMoveUci?: string;
    };

    const puzzleRow = await queryOne<{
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
          WHERE id = @id AND userId = @userId
        `,
      {
        id: puzzleId,
        userId: user.id
      }
    );

    if (!puzzleRow) {
      return NextResponse.json({ message: "Puzzle introuvable." }, { status: 404 });
    }

    const puzzle: PuzzlePayload = {
      id: puzzleRow.id,
      sourceGameId: puzzleRow.sourceGameId,
      sourcePly: puzzleRow.sourcePly,
      fen: puzzleRow.fen,
      sideToMove: puzzleRow.sideToMove,
      bestMoveUci: puzzleRow.bestMoveUci,
      themes: JSON.parse(puzzleRow.themes),
      nextReviewAt: puzzleRow.nextReviewAt,
      intervalDays: puzzleRow.intervalDays,
      repetition: puzzleRow.repetition
    };

    const updated = updatePuzzleReviewSchedule(puzzle, Boolean(body.success));
    const now = new Date().toISOString();

    await execute(
      `
      UPDATE puzzles
      SET nextReviewAt = @nextReviewAt,
          intervalDays = @intervalDays,
          repetition = @repetition,
          updatedAt = @updatedAt
      WHERE id = @id AND userId = @userId
    `,
      {
        id: puzzleId,
        userId: user.id,
        nextReviewAt: updated.nextReviewAt,
        intervalDays: updated.intervalDays,
        repetition: updated.repetition,
        updatedAt: now
      }
    );

    await execute(
      `
      INSERT INTO puzzle_attempts (userId, puzzleId, success, playedMoveUci, createdAt)
      VALUES (@userId, @puzzleId, @success, @playedMoveUci, @createdAt)
    `,
      {
        userId: user.id,
        puzzleId,
        success: body.success ? 1 : 0,
        playedMoveUci: body.playedMoveUci ?? "",
        createdAt: now
      }
    );

    return NextResponse.json({ ok: true, puzzle: updated });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible d'enregistrer le resultat du puzzle.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

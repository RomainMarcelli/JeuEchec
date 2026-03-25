import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { computeAuthoritativeClock } from "@/lib/live-clock";
import { sanitizeTimeControl } from "@/lib/time-control";
import { LiveGameState, TimeControl } from "@/lib/types";

export const runtime = "nodejs";

function parseStoredMoves(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((value): value is string => typeof value === "string");
    }
  } catch {
    // Compatibility fallback for older local rows.
  }

  if (!raw) {
    return [];
  }
  return raw
    .split(/[,\s]+/)
    .map((value) => value.trim())
    .filter((value) => value.length >= 4);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const { gameId } = await params;
    const body = (await request.json().catch(() => ({}))) as { reconnectToken?: string };

    const row = await queryOne<{
      id: string;
      reconnectToken: string;
      status: "active" | "finished" | "aborted";
      playerColor: "white" | "black";
      timeControl: string;
      fen: string;
      moves: string;
      clockWhiteMs: number;
      clockBlackMs: number;
      turn: "w" | "b";
      lastMoveAt: string;
      createdAt: string;
      updatedAt: string;
    }>(
      `
          SELECT id, reconnectToken, status, playerColor, timeControl, fen, moves, clockWhiteMs, clockBlackMs, turn, lastMoveAt, createdAt, updatedAt
          FROM live_games
          WHERE id = @id AND userId = @userId
        `,
      {
        id: gameId,
        userId: user.id
      }
    );

    if (!row) {
      return NextResponse.json({ message: "Partie introuvable." }, { status: 404 });
    }

    if (body.reconnectToken && body.reconnectToken !== row.reconnectToken) {
      return NextResponse.json({ message: "Token de reconnexion invalide." }, { status: 403 });
    }

    const storedTimeControl = sanitizeTimeControl(row.timeControl);
    const hasClock = storedTimeControl.preset !== "unlimited";

    const authoritativeClock = computeAuthoritativeClock({
      clockWhiteMs: row.clockWhiteMs,
      clockBlackMs: row.clockBlackMs,
      turn: row.turn,
      lastMoveAt: row.lastMoveAt,
      status: row.status,
      hasClock
    });

    let status: "active" | "finished" | "aborted" = row.status;
    if (row.status === "active" && authoritativeClock.timedOutSide) {
      status = "finished";
      await execute(
        `
        UPDATE live_games
        SET clockWhiteMs = @clockWhiteMs,
            clockBlackMs = @clockBlackMs,
            status = @status,
            updatedAt = @updatedAt
        WHERE id = @id AND userId = @userId
      `,
        {
          id: row.id,
          userId: user.id,
          clockWhiteMs: authoritativeClock.clockWhiteMs,
          clockBlackMs: authoritativeClock.clockBlackMs,
          status,
          updatedAt: authoritativeClock.nowIso
        }
      );
    }

    const game: LiveGameState = {
      id: row.id,
      reconnectToken: row.reconnectToken,
      status,
      playerColor: row.playerColor,
      timeControl: storedTimeControl as TimeControl,
      fen: row.fen,
      moves: parseStoredMoves(row.moves),
      clockWhiteMs: authoritativeClock.clockWhiteMs,
      clockBlackMs: authoritativeClock.clockBlackMs,
      turn: row.turn,
      lastMoveAt: row.lastMoveAt,
      createdAt: row.createdAt,
      updatedAt: authoritativeClock.nowIso
    };

    return NextResponse.json({ game });
  } catch (error) {
    console.error("[api/v1/games/:gameId/reconnect] unexpected error", error);
    return NextResponse.json(
      {
        message: "Impossible de restaurer la partie.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

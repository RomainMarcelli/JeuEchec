import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { applyIncrementAfterMove, computeAuthoritativeClock } from "@/lib/live-clock";
import { buildRateLimitKey, checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { sanitizeTimeControl } from "@/lib/time-control";
import { MoveCommitResult, TimeControl } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const { gameId } = await params;
    const ip = getClientIp(request);
    const rateLimit = checkRateLimit(
      buildRateLimitKey(["games", "move", String(user.id), gameId, ip]),
      {
        max: Number(process.env.GAME_MOVE_RATE_LIMIT_MAX ?? "400"),
        windowMs: Number(process.env.GAME_MOVE_RATE_LIMIT_WINDOW_MS ?? String(60 * 1000))
      }
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { message: "Trop de coups envoyes en peu de temps." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
            "X-RateLimit-Remaining": "0"
          }
        }
      );
    }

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
      { id: gameId, userId: user.id }
    );

    if (!row) {
      return NextResponse.json({ message: "Partie introuvable." }, { status: 404 });
    }

    if (row.status !== "active") {
      return NextResponse.json({ message: "La partie n'est plus active." }, { status: 409 });
    }

    const body = (await request.json()) as {
      moveUci?: string;
    };

    const moveUci = body.moveUci?.trim() ?? "";
    if (moveUci.length < 4) {
      return NextResponse.json({ message: "moveUci invalide." }, { status: 400 });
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

    if (authoritativeClock.timedOutSide) {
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
          status: "finished",
          updatedAt: authoritativeClock.nowIso
        }
      );

      const timeoutResponse: MoveCommitResult = {
        legal: false,
        appliedMoveUci: null,
        game: {
          id: row.id,
          reconnectToken: row.reconnectToken,
          status: "finished",
          playerColor: row.playerColor,
          timeControl: storedTimeControl,
          fen: row.fen,
          moves: JSON.parse(row.moves),
          clockWhiteMs: authoritativeClock.clockWhiteMs,
          clockBlackMs: authoritativeClock.clockBlackMs,
          turn: row.turn,
          lastMoveAt: row.lastMoveAt,
          createdAt: row.createdAt,
          updatedAt: authoritativeClock.nowIso
        }
      };
      return NextResponse.json(timeoutResponse, { status: 200 });
    }

    const game = new Chess(row.fen);
    const move = game.move({
      from: moveUci.slice(0, 2),
      to: moveUci.slice(2, 4),
      promotion: (moveUci[4] as "q" | "r" | "b" | "n" | undefined) ?? undefined
    });

    if (!move) {
      const response: MoveCommitResult = {
        legal: false,
        appliedMoveUci: null,
        game: {
          id: row.id,
          reconnectToken: row.reconnectToken,
          status: row.status,
          playerColor: row.playerColor,
          timeControl: storedTimeControl,
          fen: row.fen,
          moves: JSON.parse(row.moves),
          clockWhiteMs: authoritativeClock.clockWhiteMs,
          clockBlackMs: authoritativeClock.clockBlackMs,
          turn: row.turn,
          lastMoveAt: row.lastMoveAt,
          createdAt: row.createdAt,
          updatedAt: authoritativeClock.nowIso
        }
      };
      const out = NextResponse.json(response, { status: 200 });
      out.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
      return out;
    }

    const timeControl = storedTimeControl as TimeControl;
    const now = authoritativeClock.nowIso;
    const appliedMoveUci = `${move.from}${move.to}${move.promotion ?? ""}`;

    const moves = JSON.parse(row.moves) as string[];
    moves.push(appliedMoveUci);

    const updatedClock = applyIncrementAfterMove(authoritativeClock, move.color, timeControl);

    await execute(
      `
      UPDATE live_games
      SET fen = @fen,
          moves = @moves,
          clockWhiteMs = @clockWhiteMs,
          clockBlackMs = @clockBlackMs,
          turn = @turn,
          updatedAt = @updatedAt,
          lastMoveAt = @lastMoveAt,
          status = @status
      WHERE id = @id AND userId = @userId
    `,
      {
        id: row.id,
        userId: user.id,
        fen: game.fen(),
        moves: JSON.stringify(moves),
        clockWhiteMs: updatedClock.clockWhiteMs,
        clockBlackMs: updatedClock.clockBlackMs,
        turn: game.turn(),
        updatedAt: now,
        lastMoveAt: now,
        status: game.isGameOver() ? "finished" : "active"
      }
    );

    const updated = await queryOne<{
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
      { id: row.id, userId: user.id }
    );

    if (!updated) {
      throw new Error("Impossible de recuperer la partie live mise a jour.");
    }

    const response: MoveCommitResult = {
      legal: true,
      appliedMoveUci,
      game: {
        id: updated.id,
        reconnectToken: updated.reconnectToken,
        status: updated.status,
        playerColor: updated.playerColor,
        timeControl: sanitizeTimeControl(updated.timeControl) as TimeControl,
        fen: updated.fen,
        moves: JSON.parse(updated.moves),
        clockWhiteMs: updated.clockWhiteMs,
        clockBlackMs: updated.clockBlackMs,
        turn: updated.turn,
        lastMoveAt: updated.lastMoveAt,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt
      }
    };

    const out = NextResponse.json(response);
    out.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
    return out;
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de jouer le coup.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

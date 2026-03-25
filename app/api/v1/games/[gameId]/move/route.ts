import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { applyIncrementAfterMove, computeAuthoritativeClock } from "@/lib/live-clock";
import { buildRateLimitKey, checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { sanitizeTimeControl } from "@/lib/time-control";
import { MoveCommitResult, TimeControl } from "@/lib/types";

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

function safeCreateChess(fen: string): Chess {
  try {
    return new Chess(fen);
  } catch {
    return new Chess();
  }
}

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

    const body = (await request.json().catch(() => ({}))) as {
      moveUci?: string;
      expectedPlyBefore?: number;
      expectedFenBefore?: string;
    };

    const moveUci = body.moveUci?.trim() ?? "";
    if (moveUci.length < 4) {
      return NextResponse.json({ message: "moveUci invalide." }, { status: 400 });
    }
    const expectedPlyBefore =
      typeof body.expectedPlyBefore === "number" && Number.isInteger(body.expectedPlyBefore) && body.expectedPlyBefore >= 0
        ? body.expectedPlyBefore
        : null;
    const expectedFenBefore = typeof body.expectedFenBefore === "string" && body.expectedFenBefore.trim().length > 0 ? body.expectedFenBefore.trim() : null;
    const storedMoves = parseStoredMoves(row.moves);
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
          moves: storedMoves,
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

    if (expectedPlyBefore !== null) {
      if (expectedPlyBefore > storedMoves.length) {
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
            moves: storedMoves,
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

      if (expectedPlyBefore < storedMoves.length) {
        const alreadyApplied = storedMoves[expectedPlyBefore] === moveUci && storedMoves.length === expectedPlyBefore + 1;
        const response: MoveCommitResult = {
          legal: alreadyApplied,
          appliedMoveUci: alreadyApplied ? moveUci : null,
          game: {
            id: row.id,
            reconnectToken: row.reconnectToken,
            status: row.status,
            playerColor: row.playerColor,
            timeControl: storedTimeControl,
            fen: row.fen,
            moves: storedMoves,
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
    }

    if (expectedFenBefore && expectedFenBefore !== row.fen) {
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
          moves: storedMoves,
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

    const game = safeCreateChess(row.fen);
    let move: ReturnType<Chess["move"]> | null = null;
    try {
      move = game.move({
        from: moveUci.slice(0, 2),
        to: moveUci.slice(2, 4),
        promotion: (moveUci[4] as "q" | "r" | "b" | "n" | undefined) ?? undefined
      });
    } catch {
      move = null;
    }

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
          moves: storedMoves,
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

    const moves = [...storedMoves];
    moves.push(appliedMoveUci);

    const updatedClock = applyIncrementAfterMove(authoritativeClock, move.color, timeControl);

    const updateResult = await execute(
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
      WHERE id = @id
        AND userId = @userId
        AND status = 'active'
        AND fen = @previousFen
        AND moves = @previousMoves
        AND turn = @previousTurn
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
        status: game.isGameOver() ? "finished" : "active",
        previousFen: row.fen,
        previousMoves: row.moves,
        previousTurn: row.turn
      }
    );

    if (updateResult.changes === 0) {
      const latest = await queryOne<{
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
          id: row.id,
          userId: user.id
        }
      );

      if (!latest) {
        return NextResponse.json({ message: "Partie introuvable." }, { status: 404 });
      }

      const latestMoves = parseStoredMoves(latest.moves);
      const alreadyApplied =
        expectedPlyBefore !== null && latestMoves[expectedPlyBefore] === appliedMoveUci && latestMoves.length >= expectedPlyBefore + 1;

      const response: MoveCommitResult = {
        legal: alreadyApplied,
        appliedMoveUci: alreadyApplied ? appliedMoveUci : null,
        game: {
          id: latest.id,
          reconnectToken: latest.reconnectToken,
          status: latest.status,
          playerColor: latest.playerColor,
          timeControl: sanitizeTimeControl(latest.timeControl) as TimeControl,
          fen: latest.fen,
          moves: latestMoves,
          clockWhiteMs: latest.clockWhiteMs,
          clockBlackMs: latest.clockBlackMs,
          turn: latest.turn,
          lastMoveAt: latest.lastMoveAt,
          createdAt: latest.createdAt,
          updatedAt: latest.updatedAt
        }
      };

      const out = NextResponse.json(response, { status: 200 });
      out.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
      return out;
    }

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
        moves: parseStoredMoves(updated.moves),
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
    console.error("[api/v1/games/:gameId/move] unexpected error", error);
    return NextResponse.json(
      {
        message: "Impossible de jouer le coup.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

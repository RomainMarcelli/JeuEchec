import { randomUUID } from "node:crypto";
import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { buildRateLimitKey, checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { sanitizeTimeControl } from "@/lib/time-control";
import { LiveGameState, TimeControl } from "@/lib/types";

export const runtime = "nodejs";

function toLiveGameState(row: {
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
}): LiveGameState {
  return {
    id: row.id,
    reconnectToken: row.reconnectToken,
    status: row.status,
    playerColor: row.playerColor,
    timeControl: sanitizeTimeControl(row.timeControl) as TimeControl,
    fen: row.fen,
    moves: JSON.parse(row.moves),
    clockWhiteMs: row.clockWhiteMs,
    clockBlackMs: row.clockBlackMs,
    turn: row.turn,
    lastMoveAt: row.lastMoveAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }
    const ip = getClientIp(request);
    const rateLimit = checkRateLimit(
      buildRateLimitKey(["games", "create", String(user.id), ip]),
      {
        max: Number(process.env.GAME_CREATE_RATE_LIMIT_MAX ?? "40"),
        windowMs: Number(process.env.GAME_CREATE_RATE_LIMIT_WINDOW_MS ?? String(60 * 1000))
      }
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { message: "Trop de creations de parties. Reessayez dans quelques secondes." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
            "X-RateLimit-Remaining": "0"
          }
        }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      playerColor?: "white" | "black";
      timeControl?: TimeControl;
    };

    const playerColor = body.playerColor === "black" ? "black" : "white";
    const timeControl = sanitizeTimeControl(body.timeControl);
    const gameId = randomUUID();
    const reconnectToken = randomUUID();
    const now = new Date().toISOString();

    await execute(
      `
      INSERT INTO live_games (
        id, userId, reconnectToken, status, playerColor, timeControl, fen, moves, clockWhiteMs, clockBlackMs, turn, createdAt, updatedAt, lastMoveAt
      ) VALUES (
        @id, @userId, @reconnectToken, @status, @playerColor, @timeControl, @fen, @moves, @clockWhiteMs, @clockBlackMs, @turn, @createdAt, @updatedAt, @lastMoveAt
      )
    `,
      {
        id: gameId,
        userId: user.id,
        reconnectToken,
        status: "active",
        playerColor,
        timeControl: JSON.stringify(timeControl),
        fen: new Chess().fen(),
        moves: JSON.stringify([]),
        clockWhiteMs: timeControl.initialMs,
        clockBlackMs: timeControl.initialMs,
        turn: "w",
        createdAt: now,
        updatedAt: now,
        lastMoveAt: now
      }
    );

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
      throw new Error("Impossible de recuperer la partie live creee.");
    }

    const response = NextResponse.json({ game: toLiveGameState(row) });
    response.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
    return response;
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de creer la partie live.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

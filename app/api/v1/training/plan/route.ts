import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryAll, queryOne } from "@/lib/db";
import { buildTrainingPlan } from "@/lib/chess/training";
import { StoredGame } from "@/lib/types";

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
      LIMIT 150
    `,
    { userId }
  );

  return rows.map((row) => ({
    ...row,
    moves: JSON.parse(row.moves),
    analysis: JSON.parse(row.analysis)
  }));
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const profile = await queryOne<{ currentElo: number }>("SELECT currentElo FROM user_profiles WHERE userId = @userId", {
      userId: user.id
    });

    const history = await loadHistory(user.id);
    const plan = buildTrainingPlan(history, profile?.currentElo ?? 600);

    const now = new Date().toISOString();
    const updated = await execute(
      `
        UPDATE training_plans
        SET payload = @payload,
            updatedAt = @updatedAt
        WHERE userId = @userId
      `,
      {
        userId: user.id,
        payload: JSON.stringify(plan),
        updatedAt: now
      }
    );

    if (updated.changes === 0) {
      await execute(
        `
          INSERT INTO training_plans (userId, payload, createdAt, updatedAt)
          VALUES (@userId, @payload, @createdAt, @updatedAt)
        `,
        {
          userId: user.id,
          payload: JSON.stringify(plan),
          createdAt: now,
          updatedAt: now
        }
      );
    }

    return NextResponse.json(plan);
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de generer le plan d'entrainement.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

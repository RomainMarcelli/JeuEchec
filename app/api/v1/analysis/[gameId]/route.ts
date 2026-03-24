import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { queryAll } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const { gameId } = await params;

    const rows = await queryAll<{
      id: number;
      phase: "quick" | "deep";
      payload: string;
      summary: string;
      createdAt: string;
      updatedAt: string;
    }>(
      `
          SELECT id, phase, payload, summary, createdAt, updatedAt
          FROM analysis_reports
          WHERE userId = @userId
            AND (gameId = @gameId OR liveGameId = @liveGameId)
          ORDER BY updatedAt DESC
          LIMIT 8
        `,
      {
        userId: user.id,
        gameId: /^\d+$/.test(gameId) ? Number(gameId) : -1,
        liveGameId: gameId
      }
    );

    const reports = rows.map((row) => ({
      id: row.id,
      phase: row.phase,
      payload: JSON.parse(row.payload),
      summary: JSON.parse(row.summary),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    }));

    return NextResponse.json({ reports, latest: reports[0] ?? null });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de charger l'analyse.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

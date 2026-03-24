import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const { gameId } = await params;

    const body = (await request.json()) as {
      phase?: "quick" | "deep";
      payload?: unknown;
      summary?: Record<string, number>;
      liveGameId?: string;
    };

    const phase = body.phase === "deep" ? "deep" : "quick";
    const payload = body.payload ?? [];
    const summary = body.summary ?? {};
    const now = new Date().toISOString();

    await execute(
      `
        INSERT INTO analysis_reports (userId, gameId, liveGameId, phase, payload, summary, createdAt, updatedAt)
        VALUES (@userId, @gameId, @liveGameId, @phase, @payload, @summary, @createdAt, @updatedAt)
      `,
      {
        userId: user.id,
        gameId: /^\d+$/.test(gameId) ? Number(gameId) : null,
        liveGameId: body.liveGameId ?? null,
        phase,
        payload: JSON.stringify(payload),
        summary: JSON.stringify(summary),
        createdAt: now,
        updatedAt: now
      }
    );

    return NextResponse.json({ ok: true, phase, updatedAt: now });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de demarrer l'analyse.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

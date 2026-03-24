import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { db, ensureSchema } from "@/lib/db";

export const runtime = "nodejs";

// Ensure each authenticated user owns a persistent profile row.
function getOrCreateProfile(userId: number) {
  ensureSchema();

  const existing = db
    .prepare("SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId")
    .get({ userId }) as { id: number; initialElo: number; currentElo: number } | undefined;

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const insert = db
    .prepare(
      `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
    `
    )
    .run({
      userId,
      initialElo: 1200,
      currentElo: 1200,
      createdAt: now,
      updatedAt: now
    });

  return {
    id: Number(insert.lastInsertRowid),
    initialElo: 1200,
    currentElo: 1200
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    ensureSchema();
    const profile = getOrCreateProfile(user.id);
    return NextResponse.json(profile);
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de charger le profil.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    ensureSchema();

    const body = (await request.json()) as { initialElo?: number; currentElo?: number };
    const initialElo = Math.max(100, Math.min(3500, Number(body.initialElo ?? 1200)));
    const currentElo = Math.max(100, Math.min(3500, Number(body.currentElo ?? initialElo)));
    const now = new Date().toISOString();

    const existing = db
      .prepare("SELECT id FROM user_profiles WHERE userId = @userId")
      .get({ userId: user.id }) as { id: number } | undefined;

    if (!existing) {
      db.prepare(
        `
          INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
          VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
        `
      ).run({
        userId: user.id,
        initialElo,
        currentElo,
        createdAt: now,
        updatedAt: now
      });
    } else {
      db.prepare(
        `
          UPDATE user_profiles
          SET initialElo = @initialElo, currentElo = @currentElo, updatedAt = @updatedAt
          WHERE userId = @userId
        `
      ).run({
        userId: user.id,
        initialElo,
        currentElo,
        updatedAt: now
      });
    }

    const profile = db
      .prepare("SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId")
      .get({ userId: user.id }) as { id: number; initialElo: number; currentElo: number };

    return NextResponse.json(profile);
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de mettre a jour le profil.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 400 }
    );
  }
}

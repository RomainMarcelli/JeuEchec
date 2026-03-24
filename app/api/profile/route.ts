import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";

export const runtime = "nodejs";

// Ensure each authenticated user owns a persistent profile row.
async function getOrCreateProfile(userId: number) {
  const existing = await queryOne<{ id: number; initialElo: number; currentElo: number }>(
    "SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId",
    {
      userId
    }
  );

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  await execute(
    `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
    `,
    {
      userId,
      initialElo: 600,
      currentElo: 600,
      createdAt: now,
      updatedAt: now
    }
  );

  const created = await queryOne<{ id: number; initialElo: number; currentElo: number }>(
    "SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId",
    {
      userId
    }
  );

  if (!created) {
    throw new Error("Impossible de creer le profil utilisateur.");
  }

  return created;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const profile = await getOrCreateProfile(user.id);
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
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: "Non authentifie." }, { status: 401 });
    }

    const body = (await request.json()) as { initialElo?: number; currentElo?: number };
    const initialElo = Math.max(600, Math.min(2800, Number(body.initialElo ?? 600)));
    const currentElo = Math.max(600, Math.min(2800, Number(body.currentElo ?? initialElo)));
    const now = new Date().toISOString();

    const existing = await queryOne<{ id: number }>("SELECT id FROM user_profiles WHERE userId = @userId", {
      userId: user.id
    });

    if (!existing) {
      await execute(
        `
          INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
          VALUES (@userId, @initialElo, @currentElo, @createdAt, @updatedAt)
        `,
        {
          userId: user.id,
          initialElo,
          currentElo,
          createdAt: now,
          updatedAt: now
        }
      );
    } else {
      await execute(
        `
          UPDATE user_profiles
          SET initialElo = @initialElo, currentElo = @currentElo, updatedAt = @updatedAt
          WHERE userId = @userId
        `,
        {
          userId: user.id,
          initialElo,
          currentElo,
          updatedAt: now
        }
      );
    }

    const profile = await queryOne<{ id: number; initialElo: number; currentElo: number }>(
      "SELECT id, initialElo, currentElo FROM user_profiles WHERE userId = @userId",
      {
        userId: user.id
      }
    );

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

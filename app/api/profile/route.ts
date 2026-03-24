import { NextRequest, NextResponse } from "next/server";
import { db, ensureSchema } from "@/lib/db";

export const runtime = "nodejs";

// Ensure there is always one persistent player profile row.
function getOrCreateProfile() {
  ensureSchema();

  const existing = db
    .prepare("SELECT id, initialElo, currentElo FROM profile WHERE id = 1")
    .get() as { id: number; initialElo: number; currentElo: number } | undefined;

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  db.prepare(
    `
      INSERT INTO profile (id, initialElo, currentElo, createdAt, updatedAt)
      VALUES (1, @initialElo, @currentElo, @createdAt, @updatedAt)
    `
  ).run({
    initialElo: 1200,
    currentElo: 1200,
    createdAt: now,
    updatedAt: now
  });

  return {
    id: 1,
    initialElo: 1200,
    currentElo: 1200
  };
}

export async function GET() {
  try {
    ensureSchema();
    const profile = getOrCreateProfile();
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
    ensureSchema();

    const body = (await request.json()) as { initialElo?: number; currentElo?: number };
    const initialElo = Math.max(100, Math.min(3500, Number(body.initialElo ?? 1200)));
    const currentElo = Math.max(100, Math.min(3500, Number(body.currentElo ?? initialElo)));
    const now = new Date().toISOString();

    const exists = db.prepare("SELECT 1 FROM profile WHERE id = 1").get();

    if (!exists) {
      db.prepare(
        `
          INSERT INTO profile (id, initialElo, currentElo, createdAt, updatedAt)
          VALUES (1, @initialElo, @currentElo, @createdAt, @updatedAt)
        `
      ).run({
        initialElo,
        currentElo,
        createdAt: now,
        updatedAt: now
      });
    } else {
      db.prepare(
        `
          UPDATE profile
          SET initialElo = @initialElo, currentElo = @currentElo, updatedAt = @updatedAt
          WHERE id = 1
        `
      ).run({
        initialElo,
        currentElo,
        updatedAt: now
      });
    }

    const profile = db
      .prepare("SELECT id, initialElo, currentElo FROM profile WHERE id = 1")
      .get() as { id: number; initialElo: number; currentElo: number };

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

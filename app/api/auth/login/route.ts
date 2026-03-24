import { NextRequest, NextResponse } from "next/server";
import { createSession, getUserByEmail, setSessionCookie, verifyPassword } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = body.email?.trim() ?? "";
    const password = body.password ?? "";

    if (!email || !password) {
      return NextResponse.json({ message: "Email et mot de passe requis." }, { status: 400 });
    }

    const userRow = getUserByEmail(email);
    if (!userRow) {
      return NextResponse.json({ message: "Identifiants invalides." }, { status: 401 });
    }

    const isValid = verifyPassword(password, userRow.passwordHash, userRow.passwordSalt);
    if (!isValid) {
      return NextResponse.json({ message: "Identifiants invalides." }, { status: 401 });
    }

    const token = createSession(userRow.id);
    const response = NextResponse.json({
      user: {
        id: userRow.id,
        username: userRow.username,
        email: userRow.email
      }
    });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    return NextResponse.json(
      {
        message: "Impossible de se connecter.",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

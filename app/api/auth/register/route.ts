import { NextRequest, NextResponse } from "next/server";
import { createSession, createUser, setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { username?: string; email?: string; password?: string };
    const username = body.username?.trim() ?? "";
    const email = body.email?.trim() ?? "";
    const password = body.password ?? "";

    if (username.length < 3 || username.length > 24) {
      return NextResponse.json({ message: "Le pseudo doit contenir entre 3 et 24 caracteres." }, { status: 400 });
    }
    if (!email.includes("@")) {
      return NextResponse.json({ message: "Email invalide." }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ message: "Le mot de passe doit contenir au moins 8 caracteres." }, { status: 400 });
    }

    const user = createUser({ username, email, password });
    const token = createSession(user.id);
    const response = NextResponse.json({ user });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";

    if (message.includes("UNIQUE") || message.includes("constraint")) {
      return NextResponse.json({ message: "Pseudo ou email deja utilise." }, { status: 409 });
    }

    return NextResponse.json({ message: "Impossible de creer le compte.", error: message }, { status: 500 });
  }
}

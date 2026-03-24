import { NextRequest, NextResponse } from "next/server";
import { createSession, createUser, setSessionCookie } from "@/lib/auth";
import { buildRateLimitKey, checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidUsername(username: string): boolean {
  return /^[A-Za-z0-9_-]{3,24}$/.test(username);
}

function isStrongEnoughPassword(password: string): boolean {
  if (password.length < 8 || password.length > 128) {
    return false;
  }
  return /[A-Za-z]/.test(password) && /\d/.test(password);
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rateLimit = checkRateLimit(
      buildRateLimitKey(["auth", "register", ip]),
      {
        max: Number(process.env.AUTH_REGISTER_RATE_LIMIT_MAX ?? "10"),
        windowMs: Number(process.env.AUTH_REGISTER_RATE_LIMIT_WINDOW_MS ?? String(10 * 60 * 1000))
      }
    );

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { message: "Trop de tentatives. Reessayez dans quelques minutes." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
            "X-RateLimit-Remaining": "0"
          }
        }
      );
    }

    const body = (await request.json()) as { username?: string; email?: string; password?: string };
    const username = body.username?.trim() ?? "";
    const email = body.email?.trim() ?? "";
    const password = body.password ?? "";

    if (!isValidUsername(username)) {
      return NextResponse.json({ message: "Le pseudo doit contenir 3 a 24 caracteres (lettres, chiffres, _ ou -)." }, { status: 400 });
    }
    if (!isValidEmail(email)) {
      return NextResponse.json({ message: "Email invalide." }, { status: 400 });
    }
    if (!isStrongEnoughPassword(password)) {
      return NextResponse.json({ message: "Mot de passe trop faible (8+ caracteres, au moins 1 lettre et 1 chiffre)." }, { status: 400 });
    }

    const user = await createUser({ username, email, password });
    const token = await createSession(user.id);
    const response = NextResponse.json({ user });
    setSessionCookie(response, token);
    response.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";

    if (message.includes("UNIQUE") || message.includes("constraint")) {
      return NextResponse.json({ message: "Pseudo ou email deja utilise." }, { status: 409 });
    }

    return NextResponse.json({ message: "Impossible de creer le compte." }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { createSession, getUserByEmail, setSessionCookie, verifyPassword } from "@/lib/auth";
import { buildRateLimitKey, checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = body.email?.trim() ?? "";
    const password = body.password ?? "";
    const ip = getClientIp(request);

    const rateLimit = checkRateLimit(
      buildRateLimitKey(["auth", "login", ip, email || "anonymous"]),
      {
        max: Number(process.env.AUTH_LOGIN_RATE_LIMIT_MAX ?? "20"),
        windowMs: Number(process.env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS ?? String(5 * 60 * 1000))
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

    if (!email || !password) {
      return NextResponse.json({ message: "Email et mot de passe requis." }, { status: 400 });
    }

    const userRow = await getUserByEmail(email);
    if (!userRow) {
      return NextResponse.json({ message: "Identifiants invalides." }, { status: 401 });
    }

    const isValid = verifyPassword(password, userRow.passwordHash, userRow.passwordSalt);
    if (!isValid) {
      return NextResponse.json({ message: "Identifiants invalides." }, { status: 401 });
    }

    const token = await createSession(userRow.id);
    const response = NextResponse.json({
      user: {
        id: userRow.id,
        username: userRow.username,
        email: userRow.email
      }
    });
    setSessionCookie(response, token);
    response.headers.set("X-RateLimit-Remaining", String(rateLimit.remaining));
    return response;
  } catch {
    return NextResponse.json(
      {
        message: "Impossible de se connecter."
      },
      { status: 500 }
    );
  }
}

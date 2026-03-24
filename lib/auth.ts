import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { execute, queryOne } from "@/lib/db";
import { AuthUser } from "@/lib/types";

export const SESSION_COOKIE_NAME = "echec_session";
const SESSION_DURATION_DAYS = 30;

interface SessionRow {
  token: string;
  userId: number;
  expiresAt: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string, salt?: string): { passwordHash: string; passwordSalt: string } {
  const finalSalt = salt ?? randomBytes(16).toString("hex");
  const hash = scryptSync(password, finalSalt, 64).toString("hex");
  return {
    passwordHash: hash,
    passwordSalt: finalSalt
  };
}

export function verifyPassword(password: string, passwordHash: string, passwordSalt: string): boolean {
  const calculated = scryptSync(password, passwordSalt, 64);
  const expected = Buffer.from(passwordHash, "hex");
  if (calculated.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(calculated, expected);
}

export async function createSession(userId: number): Promise<string> {
  const token = `${randomBytes(18).toString("hex")}.${randomBytes(18).toString("hex")}`;
  const now = new Date();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + SESSION_DURATION_DAYS);

  await execute(
    `
      INSERT INTO sessions (token, userId, expiresAt, createdAt)
      VALUES (@token, @userId, @expiresAt, @createdAt)
    `,
    {
      token,
      userId,
      expiresAt: expires.toISOString(),
      createdAt: now.toISOString()
    }
  );

  return token;
}

export async function destroySession(token: string): Promise<void> {
  await execute("DELETE FROM sessions WHERE token = @token", { token });
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DURATION_DAYS * 24 * 60 * 60
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0
  });
}

export function getSessionTokenFromRequest(request: NextRequest): string | null {
  return request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function getSessionUser(request: NextRequest): Promise<AuthUser | null> {
  const token = getSessionTokenFromRequest(request);
  if (!token) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const session = await queryOne<SessionRow>("SELECT token, userId, expiresAt FROM sessions WHERE token = @token", { token });

  if (!session) {
    return null;
  }

  if (session.expiresAt <= nowIso) {
    await destroySession(token);
    return null;
  }

  const user = await queryOne<AuthUser>("SELECT id, username, email FROM users WHERE id = @id", { id: session.userId });
  return user ?? null;
}

export async function getUserByEmail(email: string): Promise<(AuthUser & { passwordHash: string; passwordSalt: string }) | null> {
  const row = await queryOne<AuthUser & { passwordHash: string; passwordSalt: string }>(
    "SELECT id, username, email, passwordHash, passwordSalt FROM users WHERE email = @email",
    {
      email: normalizeEmail(email)
    }
  );

  return row ?? null;
}

export async function createUser(params: { username: string; email: string; password: string }): Promise<AuthUser> {
  const now = new Date().toISOString();
  const normalizedEmail = normalizeEmail(params.email);
  const { passwordHash, passwordSalt } = hashPassword(params.password);

  const created = await execute(
    `
      INSERT INTO users (username, email, passwordHash, passwordSalt, createdAt, updatedAt)
      VALUES (@username, @email, @passwordHash, @passwordSalt, @createdAt, @updatedAt)
    `,
    {
      username: params.username.trim(),
      email: normalizedEmail,
      passwordHash,
      passwordSalt,
      createdAt: now,
      updatedAt: now
    }
  );

  let userId = created.lastInsertRowid;

  if (!userId) {
    const user = await queryOne<{ id: number }>("SELECT id FROM users WHERE email = @email", { email: normalizedEmail });
    userId = user?.id ?? 0;
  }

  if (!userId) {
    throw new Error("Impossible de recuperer l'identifiant utilisateur.");
  }

  await execute(
    `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, 600, 600, @createdAt, @updatedAt)
    `,
    {
      userId,
      createdAt: now,
      updatedAt: now
    }
  );

  return {
    id: userId,
    username: params.username.trim(),
    email: normalizedEmail
  };
}

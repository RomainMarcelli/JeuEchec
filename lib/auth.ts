import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db, ensureSchema } from "@/lib/db";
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

export function createSession(userId: number): string {
  ensureSchema();
  const token = `${randomBytes(18).toString("hex")}.${randomBytes(18).toString("hex")}`;
  const now = new Date();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + SESSION_DURATION_DAYS);

  db.prepare(
    `
      INSERT INTO sessions (token, userId, expiresAt, createdAt)
      VALUES (@token, @userId, @expiresAt, @createdAt)
    `
  ).run({
    token,
    userId,
    expiresAt: expires.toISOString(),
    createdAt: now.toISOString()
  });

  return token;
}

export function destroySession(token: string): void {
  ensureSchema();
  db.prepare("DELETE FROM sessions WHERE token = @token").run({ token });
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

export function getSessionUser(request: NextRequest): AuthUser | null {
  ensureSchema();
  const token = getSessionTokenFromRequest(request);
  if (!token) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const session = db
    .prepare("SELECT token, userId, expiresAt FROM sessions WHERE token = @token")
    .get({ token }) as SessionRow | undefined;

  if (!session) {
    return null;
  }

  if (session.expiresAt <= nowIso) {
    destroySession(token);
    return null;
  }

  const user = db
    .prepare("SELECT id, username, email FROM users WHERE id = @id")
    .get({ id: session.userId }) as AuthUser | undefined;

  return user ?? null;
}

export function getUserByEmail(email: string): AuthUser & { passwordHash: string; passwordSalt: string } | null {
  ensureSchema();
  const row = db
    .prepare("SELECT id, username, email, passwordHash, passwordSalt FROM users WHERE email = @email")
    .get({ email: normalizeEmail(email) }) as (AuthUser & { passwordHash: string; passwordSalt: string }) | undefined;

  return row ?? null;
}

export function createUser(params: { username: string; email: string; password: string }): AuthUser {
  ensureSchema();
  const now = new Date().toISOString();
  const normalizedEmail = normalizeEmail(params.email);
  const { passwordHash, passwordSalt } = hashPassword(params.password);

  const result = db
    .prepare(
      `
        INSERT INTO users (username, email, passwordHash, passwordSalt, createdAt, updatedAt)
        VALUES (@username, @email, @passwordHash, @passwordSalt, @createdAt, @updatedAt)
      `
    )
    .run({
      username: params.username.trim(),
      email: normalizedEmail,
      passwordHash,
      passwordSalt,
      createdAt: now,
      updatedAt: now
    });

  const userId = Number(result.lastInsertRowid);

  db.prepare(
    `
      INSERT INTO user_profiles (userId, initialElo, currentElo, createdAt, updatedAt)
      VALUES (@userId, 1200, 1200, @createdAt, @updatedAt)
    `
  ).run({
    userId,
    createdAt: now,
    updatedAt: now
  });

  return {
    id: userId,
    username: params.username.trim(),
    email: normalizedEmail
  };
}

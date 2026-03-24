import { NextRequest } from "next/server";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

interface RateLimitOptions {
  max: number;
  windowMs: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const store = new Map<string, RateLimitBucket>();

function nowMs(): number {
  return Date.now();
}

function cleanupExpired(currentMs: number): void {
  for (const [key, bucket] of store.entries()) {
    if (bucket.resetAt <= currentMs) {
      store.delete(key);
    }
  }
}

function sanitizeKeyPart(value: string): string {
  return value.trim().toLowerCase().slice(0, 128);
}

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      return sanitizeKeyPart(first);
    }
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    return sanitizeKeyPart(realIp);
  }

  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) {
    return sanitizeKeyPart(cfIp);
  }

  return "unknown";
}

export function buildRateLimitKey(parts: string[]): string {
  return parts.map((part) => sanitizeKeyPart(part)).join(":");
}

export function checkRateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const currentMs = nowMs();
  cleanupExpired(currentMs);

  const max = Math.max(1, Math.floor(options.max));
  const windowMs = Math.max(1_000, Math.floor(options.windowMs));
  const existing = store.get(key);

  if (!existing || existing.resetAt <= currentMs) {
    store.set(key, {
      count: 1,
      resetAt: currentMs + windowMs
    });
    return {
      allowed: true,
      remaining: Math.max(0, max - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000)
    };
  }

  if (existing.count >= max) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - currentMs) / 1000))
    };
  }

  existing.count += 1;
  store.set(key, existing);
  return {
    allowed: true,
    remaining: Math.max(0, max - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - currentMs) / 1000))
  };
}

export function resetRateLimitStoreForTests(): void {
  store.clear();
}

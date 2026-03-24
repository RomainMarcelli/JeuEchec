import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";

describe("API auth security hardening", () => {
  let sandbox: DbSandbox;

  beforeEach(() => {
    sandbox = createDbSandbox();
    process.env.AUTH_LOGIN_RATE_LIMIT_MAX = "2";
    process.env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS = String(60_000);
    process.env.AUTH_REGISTER_RATE_LIMIT_MAX = "1";
    process.env.AUTH_REGISTER_RATE_LIMIT_WINDOW_MS = String(60_000);
  });

  afterEach(() => {
    return (async () => {
      delete process.env.AUTH_LOGIN_RATE_LIMIT_MAX;
      delete process.env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS;
      delete process.env.AUTH_REGISTER_RATE_LIMIT_MAX;
      delete process.env.AUTH_REGISTER_RATE_LIMIT_WINDOW_MS;

      try {
        const dbModule = await import("@/lib/db");
        await dbModule.closeDatabasesForTests();
      } catch {
        // no-op
      } finally {
        vi.resetModules();
        sandbox.cleanup();
      }
    })();
  });

  it("bloque les tentatives de login excessives (429)", async () => {
    const registerRoute = await import("@/app/api/auth/register/route");
    const loginRoute = await import("@/app/api/auth/login/route");

    const registerRequest = new NextRequest(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10"
        },
        body: JSON.stringify({
          username: "secure_user",
          email: "secure@test.local",
          password: "password123"
        })
      })
    );
    const registerResponse = await registerRoute.POST(registerRequest);
    expect(registerResponse.status).toBe(200);

    const loginPayload = {
      email: "secure@test.local",
      password: "wrong-password"
    };

    const first = await loginRoute.POST(
      new NextRequest(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.20"
          },
          body: JSON.stringify(loginPayload)
        })
      )
    );
    expect(first.status).toBe(401);

    const second = await loginRoute.POST(
      new NextRequest(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.20"
          },
          body: JSON.stringify(loginPayload)
        })
      )
    );
    expect(second.status).toBe(401);

    const third = await loginRoute.POST(
      new NextRequest(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.20"
          },
          body: JSON.stringify(loginPayload)
        })
      )
    );
    expect(third.status).toBe(429);
  });

  it("bloque les creations de compte excessives (429)", async () => {
    const registerRoute = await import("@/app/api/auth/register/route");

    const first = await registerRoute.POST(
      new NextRequest(
        new Request("http://localhost/api/auth/register", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "192.0.2.44"
          },
          body: JSON.stringify({
            username: "account_one",
            email: "account.one@test.local",
            password: "password123"
          })
        })
      )
    );
    expect(first.status).toBe(200);

    const second = await registerRoute.POST(
      new NextRequest(
        new Request("http://localhost/api/auth/register", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "192.0.2.44"
          },
          body: JSON.stringify({
            username: "account_two",
            email: "account.two@test.local",
            password: "password123"
          })
        })
      )
    );
    expect(second.status).toBe(429);
  });
});

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDbSandbox, type DbSandbox } from "./helpers/db";

async function createAuthCookie(): Promise<string> {
  const authRoute = await import("@/app/api/auth/register/route");
  const request = new NextRequest(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "v1_user",
        email: "v1@test.local",
        password: "password123"
      })
    })
  );

  const response = await authRoute.POST(request);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

describe("API /api/v1/training/plan", () => {
  let sandbox: DbSandbox;

  beforeEach(() => {
    sandbox = createDbSandbox();
  });

  afterEach(() => {
    return (async () => {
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

  it("retourne un plan d'entrainement", async () => {
    const route = await import("@/app/api/v1/training/plan/route");
    const cookie = await createAuthCookie();

    const request = new NextRequest(
      new Request("http://localhost/api/v1/training/plan", {
        headers: { cookie }
      })
    );

    const response = await route.GET(request);
    const body = (await response.json()) as { plan: unknown[]; generatedAt: string };

    expect(response.status).toBe(200);
    expect(Array.isArray(body.plan)).toBe(true);
    expect(typeof body.generatedAt).toBe("string");
  });
});

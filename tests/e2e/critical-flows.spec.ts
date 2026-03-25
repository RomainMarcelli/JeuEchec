import { expect, test } from "@playwright/test";

let sharedSessionToken: string | null = null;

async function registerAndAttachSession(page: import("@playwright/test").Page): Promise<string> {
  let sessionToken = sharedSessionToken;
  if (!sessionToken) {
    const stamp = Date.now();
    const forwardedFor = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    const response = await page.request.post("/api/auth/register", {
      headers: {
        "x-forwarded-for": forwardedFor
      },
      data: {
        username: `critical_${stamp}`,
        email: `critical.${stamp}@test.local`,
        password: "password123"
      }
    });

    expect(response.status()).toBe(200);
    const rawSetCookie = response.headers()["set-cookie"] ?? "";
    const sessionMatch = rawSetCookie.match(/echec_session=([^;]+)/);
    expect(sessionMatch).toBeTruthy();
    sessionToken = sessionMatch?.[1] ?? "";
    expect(sessionToken.length).toBeGreaterThan(0);
    sharedSessionToken = sessionToken;
  }

  await page.context().addCookies([
    {
      name: "echec_session",
      value: sessionToken,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      sameSite: "Lax"
    }
  ]);

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Paramettre de jeu" })).toBeVisible();
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
  return `echec_session=${sessionToken}`;
}

test("critical flow: navigation laterale stable", async ({ page }) => {
  await registerAndAttachSession(page);

  await expect(page.getByTestId("board-shell")).toBeVisible();

  await page.getByRole("button", { name: "Analyse" }).click();
  await expect(page.getByRole("heading", { name: "Analyse" })).toBeVisible();

  await page.getByRole("button", { name: "Parties" }).click();
  await expect(page.getByRole("heading", { name: "Historique des parties" })).toBeVisible();

  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("board-shell")).toBeVisible();
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
});

test("critical flow: seed historique via API puis ouverture review", async ({ page }) => {
  const cookie = await registerAndAttachSession(page);

  const seed = await page.request.post("/api/games", {
    headers: {
      cookie
    },
    data: {
      result: "win",
      botElo: 600,
      playerColor: "white",
      opening: "Test ouverture",
      pgn: "1. e4 e5",
      moves: ["e2e4", "e7e5"],
      analysis: []
    }
  });
  expect(seed.status()).toBe(200);

  await page.reload();
  await expect(page.getByRole("button", { name: "Paramettre de jeu" })).toBeVisible();

  await page.getByRole("button", { name: "Parties" }).click();
  await expect(page.getByRole("heading", { name: "Historique des parties" })).toBeVisible();
  await page.locator(".history-item").first().click();

  await expect(page.locator("text=Navigation review")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coups" })).toBeVisible();
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
});

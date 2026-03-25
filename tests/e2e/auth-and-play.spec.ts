import { expect, test } from "@playwright/test";

async function register(page: import("@playwright/test").Page): Promise<void> {
  const stamp = Date.now();
  const username = `user_${stamp}`;
  const email = `user.${stamp}@test.local`;

  await page.goto("/");
  await page.getByRole("button", { name: "Creer un compte" }).click();
  await page.getByPlaceholder("Pseudo").fill(username);
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Mot de passe").fill("password123");
  await page.getByRole("button", { name: "Creer le compte" }).click();
  await expect(page.getByRole("button", { name: "Paramettre de jeu" })).toBeVisible();
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
  await page.waitForTimeout(400);
}

test("inscription puis affichage temps illimite par defaut", async ({ page }) => {
  await register(page);

  await expect(page.getByRole("button", { name: "Paramettre de jeu" })).toBeVisible();
  await expect(page.locator("text=Temps illimite")).toBeVisible();
  await expect(page.getByTestId("board-shell")).toBeVisible();
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
});

test("paramettre de jeu: temps perso et couleur noirs", async ({ page }) => {
  await register(page);

  await page.getByRole("button", { name: "Paramettre de jeu" }).click();
  await expect(page.getByRole("heading", { name: "Paramettre de jeu" })).toBeVisible();
  const settingsRoot = page.locator(".settings-card-hero");
  await expect(settingsRoot).toBeVisible();

  await page.getByRole("button", { name: "Modifier la configuration" }).click();
  await expect(page.getByRole("dialog", { name: "Configuration de partie" })).toBeVisible();
  await page.getByTestId("settings-color-black").click();
  await page.getByRole("button", { name: "Personnalise" }).click();
  await page.locator("#custom-minutes-input").fill("7");
  await page.locator("#custom-increment-input").fill("3");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("text=Parametre enregistre.")).toBeVisible();
  await expect(page.locator("text=7+3")).toBeVisible();
  await page.getByRole("button", { name: "Lancer la partie" }).click();
  await expect(page.locator("text=PERSO 7+3")).toBeVisible();

  await page.getByRole("button", { name: "Paramettre de jeu" }).click();
  await expect(page.locator("text=Couleur choisie")).toBeVisible();
  await expect(page.getByTestId("settings-player-color-value")).toHaveText("Noirs");
  await expect(page.locator("text=Erreur API")).toHaveCount(0);
});

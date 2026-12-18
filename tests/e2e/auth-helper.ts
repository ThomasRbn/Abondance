import { expect, type Page } from "@playwright/test"

export const DEFAULT_USERNAME = "thomas"
export const DEFAULT_PASSWORD = "password-1234"

/**
 * Ensures the default household account exists and signs the page in.
 * Handles both a brand-new database (/setup) and an already-initialized one (/sign-in).
 */
export async function signInAsDefault(
  page: Page,
  username = DEFAULT_USERNAME,
  password = DEFAULT_PASSWORD
) {
  await page.goto("/")
  await page.waitForLoadState("networkidle")

  const pathname = new URL(page.url()).pathname
  if (pathname === "/setup") {
    await page.getByLabel(/Identifiant|Username/).fill(username)
    await page.getByLabel(/^(Mot de passe|Password)$/).fill(password)
    await page
      .getByLabel(/Confirmer le mot de passe|Confirm password/)
      .fill(password)
    await page
      .getByRole("button", { name: /Créer le compte|Create account/ })
      .click()
    await expect(page).toHaveURL(/\/$/)
    await page.waitForLoadState("networkidle")
    return
  }

  if (pathname === "/sign-in") {
    await page.getByLabel(/Identifiant|Username/).fill(username)
    await page.getByLabel(/^(Mot de passe|Password)$/).fill(password)
    await page.getByRole("button", { name: /Se connecter|Sign in/ }).click()
    await expect(page).toHaveURL(/\/$/)
    await page.waitForLoadState("networkidle")
  }
}

export async function signIn(page: Page, username: string, password: string) {
  await page.goto("/sign-in")
  await page.waitForLoadState("networkidle")
  await page.getByLabel(/Identifiant|Username/).fill(username)
  await page.getByLabel(/^(Mot de passe|Password)$/).fill(password)
  await page.getByRole("button", { name: /Se connecter|Sign in/ }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.waitForLoadState("networkidle")
}

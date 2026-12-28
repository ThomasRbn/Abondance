import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("suggests what is running out once", async ({ page }, testInfo) => {
  // Both devices share one database.
  const name = `Chicorée ${testInfo.project.name}`
  await signInAsDefault(page)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  const field = page.getByRole("combobox", { name: "Ajouter un produit" })
  await field.fill(name)
  await field.press("Enter")
  const row = page
    .getByRole("region", { name: "Placards" })
    .getByRole("listitem")
    .filter({ hasText: name })
  await row.getByRole("button", { expanded: false }).click()
  await row
    .getByLabel("Proposer d’en racheter", { exact: true })
    .selectOption("almost_empty")
  await row.getByRole("button", { name: "Enregistrer le seuil" }).click()
  const levels = page.getByRole("region", { name: "Seuils de rachat" })
  const level = levels.getByRole("listitem").filter({ hasText: name })
  await expect(level).toContainText("Presque vide ou fini")
  const fits = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
    ).toBeLessThanOrEqual(0)
  await fits()

  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  const low = page.getByRole("region", { name: "Bientôt fini" })
  await expect(low.getByText(name)).toHaveCount(0)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  await row.getByRole("button", { name: `Fini : ${name}` }).click()
  await expect(row).toHaveCount(0)

  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  await expect(low.getByText(name)).toBeVisible()
  await fits()
  await low.getByRole("button", { name: `Ajouter : ${name}` }).click()
  await expect(page.locator("summary", { hasText: name })).toBeVisible()
  await expect(low.getByText(name)).toHaveCount(0)

  // Leaves nothing for the next test, and it does not come back.
  await page.locator("summary", { hasText: name }).click()
  await page.getByRole("button", { name: `Retirer : ${name}` }).click()
  await expect(page.locator("summary", { hasText: name })).toHaveCount(0)
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(low.getByText(name)).toHaveCount(0)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  await level.getByRole("button").click()
  await expect(level).toHaveCount(0)
})

test("asks again about what a meal may have finished", async ({
  page,
}, testInfo) => {
  const suffix = testInfo.project.name
  const grain = `Millet ${suffix}`
  const title = `Galettes de millet ${suffix}`
  await signInAsDefault(page)
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill(title)
  await page.getByLabel("Nom", { exact: true }).fill(grain)
  await page.getByLabel("Quantité", { exact: true }).fill("200")
  await page.getByLabel("Unité", { exact: true }).selectOption("g")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
  await expect(page.getByText("Ajoutée", { exact: true })).toBeVisible()

  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un produit" })
  await form.getByRole("combobox", { name: "Ajouter un produit" }).fill(grain)
  await form.getByLabel("Reste").selectOption("almost_empty")
  await form.getByRole("button", { name: "Ajouter", exact: true }).click()
  const row = page.getByRole("listitem").filter({ hasText: grain })
  await expect(row).toBeVisible()
  await expect(row.getByText("À vérifier")).toHaveCount(0)

  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  const status = page.getByRole("status")
  await page.getByRole("button", { name: `J’ai cuisiné : ${title}` }).click()
  await expect(status).toContainText("Cuisiné")
  await page.getByRole("link", { name: "Réserve", exact: true }).click()
  await expect(row.getByText("À vérifier")).toBeVisible()
  await row.getByRole("button", { name: `Toujours là : ${grain}` }).click()
  await expect(row.getByText("À vérifier")).toHaveCount(0)
  await status.getByRole("button", { name: "Annuler" }).click()
  await expect(row.getByText("À vérifier")).toBeVisible()

  // Leaves nothing for the next test.
  await row.getByRole("button", { name: `Fini : ${grain}` }).click()
  await expect(row).toHaveCount(0)
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  const change = page.getByRole("button", {
    name: `Modifier le repas : ${title}`,
  })
  await change.click()
  await page.getByRole("button", { name: "Pas cuisiné" }).click()
  await expect(status).toContainText("À cuisiner")
  await change.click()
  await page.getByRole("button", { name: "Retirer" }).click()
  await expect(status).toContainText("Repas retiré")
})

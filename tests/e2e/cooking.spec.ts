import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("takes a cooked meal out of the pantry, and corrects it", async ({
  page,
}, testInfo) => {
  const suffix = testInfo.project.name
  const grain = `Épeautre ${suffix}`
  const title = `Risotto d’épeautre ${suffix}`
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
  await form.getByLabel("Reste").selectOption("exact")
  await form.getByLabel("Quantité", { exact: true }).fill("1000")
  await form.getByLabel("Unité", { exact: true }).selectOption("g")
  await form.getByRole("button", { name: "Ajouter", exact: true }).click()
  await expect(page.getByRole("status")).toContainText(grain)

  const left = async (quantity: RegExp) => {
    await page.getByRole("link", { name: "Réserve", exact: true }).click()
    await expect(
      page.getByRole("listitem").filter({ hasText: grain })
    ).toContainText(quantity)
    await page.getByRole("link", { name: "Semaine", exact: true }).click()
  }
  await left(/1.?000\sg/)
  const status = page.getByRole("status")
  const cook = page.getByRole("button", { name: `J’ai cuisiné : ${title}` })
  await cook.click()
  await expect(status).toContainText("Cuisiné")
  await status.getByRole("button", { name: "Annuler" }).click()
  await expect(status).toContainText("À cuisiner")
  await left(/1.?000\sg/)
  await cook.click()
  await expect(status).toContainText("Cuisiné")
  await left(/[^0]\d00\sg/)

  const change = page.getByRole("button", {
    name: `Modifier le repas : ${title}`,
  })
  await change.click()
  await page.getByLabel(grain, { exact: true }).fill("350")
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(status).toContainText("Cuisiné")
  await left(/650\sg/)

  // Leaves nothing for the next test.
  await change.click()
  await page.getByRole("button", { name: "Pas cuisiné" }).click()
  await expect(status).toContainText("À cuisiner")
  await left(/1.?000\sg/)
  await change.click()
  await page.getByRole("button", { name: "Retirer" }).click()
  await expect(status).toContainText("Repas retiré")
  await page.getByRole("link", { name: "Réserve", exact: true }).click()
  await page.getByRole("button", { name: `Fini : ${grain}` }).click()
  await expect(page.getByRole("status")).toContainText(grain)
})

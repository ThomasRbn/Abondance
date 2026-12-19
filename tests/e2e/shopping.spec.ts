import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("lists what the planned meals need", async ({ page }, testInfo) => {
  // Both devices share one database.
  const suffix = testInfo.project.name
  const ingredient = `Zirconette ${suffix}`
  await signInAsDefault(page)
  for (const [title, quantity] of [
    [`Poêlée ${suffix}`, "300"],
    [`Purée ${suffix}`, "450"],
  ] as const) {
    await page.goto("/recipes/new")
    await page.waitForLoadState("networkidle")
    await page.getByLabel("Titre", { exact: true }).fill(title)
    await page.getByLabel("Nom", { exact: true }).fill(ingredient)
    await page.getByLabel("Quantité", { exact: true }).fill(quantity)
    await page.getByLabel("Unité", { exact: true }).selectOption("g")
    await page.getByRole("button", { name: "Enregistrer" }).click()
    await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
    await expect(page.getByText("Ajoutée", { exact: true })).toBeVisible()
  }
  await page.getByRole("link", { name: "Voir la semaine" }).click()
  await page.getByRole("link", { name: "Courses" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Courses")
  const item = page
    .getByRole("listitem")
    .filter({ hasText: ingredient })
    .first()
  await expect(item.locator("summary")).toHaveText(/750\sg$/)

  // Each item says what it is for.
  await item.locator("summary").click()
  await expect(item.getByRole("link")).toHaveText([/^Poêlée/, /^Purée/])

  // Without one of the meals.
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  for (const [title, left] of [
    [`Poêlée ${suffix}`, /450\sg$/],
    [`Purée ${suffix}`, null],
  ] as const) {
    await page
      .getByRole("button", { name: `Modifier le repas : ${title}` })
      .click()
    await page.getByRole("button", { name: "Retirer" }).click()
    await expect(page.getByRole("status")).toContainText("Repas retiré")
    await page.getByRole("link", { name: "Courses" }).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Courses")
    if (left) await expect(item.locator("summary")).toHaveText(left)
    else await expect(page.getByText(ingredient)).toHaveCount(0)
    await page.getByRole("link", { name: "Semaine", exact: true }).click()
  }
})

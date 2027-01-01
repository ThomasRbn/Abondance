import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("puts a product away, uses it and finishes it", async ({
  page,
}, testInfo) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  // Both devices share one database.
  const name = `Boulgour ${testInfo.project.name}`
  await signInAsDefault(page)
  await page.getByRole("link", { name: "Réserve" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Réserve")
  await page.waitForLoadState("networkidle")

  const form = page.getByRole("form", { name: "Ajouter un produit" })
  const field = form.getByRole("combobox", { name: "Ajouter un produit" })
  await field.fill(name)
  await field.press("Enter")
  const row = page.getByRole("listitem").filter({ hasText: name })
  await expect(
    page.getByRole("region", { name: "Placards" }).getByText(name)
  ).toBeVisible()
  await expect(row.getByText("Plein")).toBeVisible()

  await row.getByRole("button", { name: `Entamé : ${name}` }).click()
  await expect(row.getByText("Entamé", { exact: true })).toBeVisible()
  await row.getByRole("button", { name: `Presque vide : ${name}` }).click()
  await page.getByRole("button", { name: "Annuler" }).click()
  await expect(page.getByText("Annulé.")).toBeVisible()
  await expect(row.getByText("Entamé", { exact: true })).toBeVisible()

  // Moved, and measured.
  await row.getByRole("button", { expanded: false }).click()
  await row.getByLabel("Emplacement").selectOption("fridge")
  await row.getByLabel("Reste").selectOption("exact")
  await row.getByLabel("Quantité", { exact: true }).fill("1,5")
  await row.getByLabel("Unité").selectOption("kg")
  await row.getByRole("button", { name: "Enregistrer", exact: true }).click()
  const fridge = page.getByRole("region", { name: "Réfrigérateur" })
  await expect(fridge.getByText(name)).toBeVisible()
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(row.getByText(/^1,5\skg$/)).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await row.getByRole("button", { name: `Fini : ${name}` }).click()
  await expect(row).toHaveCount(0)
  expect(errors).toEqual([])
})

test("buys only what the pantry does not have", async ({ page }, testInfo) => {
  const suffix = testInfo.project.name
  const grain = `Quinoa ${suffix}`
  const title = `Salade tiède ${suffix}`
  await signInAsDefault(page)
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill(title)
  await page.getByLabel("Nom", { exact: true }).fill(grain)
  await page.getByLabel("Quantité", { exact: true }).fill("700")
  await page.getByLabel("Unité", { exact: true }).selectOption("g")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
  await expect(page.getByText("Ajoutée", { exact: true })).toBeVisible()

  const putAway = async (quantity: string) => {
    await page.goto("/pantry")
    await page.waitForLoadState("networkidle")
    const form = page.getByRole("form", { name: "Ajouter un produit" })
    await form.getByRole("combobox", { name: "Ajouter un produit" }).fill(grain)
    await form.getByLabel("Reste").selectOption("exact")
    await form.getByLabel("Quantité", { exact: true }).fill(quantity)
    await form.getByLabel("Unité", { exact: true }).selectOption("g")
    await form.getByRole("button", { name: "Ajouter", exact: true }).click()
    await expect(page.getByRole("status")).toContainText(grain)
    await page.goto("/shopping")
    await page.waitForLoadState("networkidle")
  }
  const row = page.locator("summary", { hasText: grain })
  await putAway("300")
  await expect(row).toHaveText(/400\sg$/)
  await row.click()
  await expect(page.getByText("Déjà à la maison")).toBeVisible()

  await putAway("450")
  await expect(row).toHaveCount(0)
  const home = page.getByRole("region", { name: "Déjà à la maison" })
  await expect(home.getByRole("listitem")).toHaveText([/700\sg$/])

  // Leaves nothing for the next test.
  await page.getByRole("link", { name: "Corriger la réserve" }).click()
  for (const left of [1, 0]) {
    await page
      .getByRole("button", { name: `Fini : ${grain}` })
      .first()
      .click()
    await expect(
      page.getByRole("button", { name: `Fini : ${grain}` })
    ).toHaveCount(left)
  }
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  await page
    .getByRole("button", { name: `Modifier le repas : ${title}` })
    .click()
  await page.getByRole("button", { name: "Retirer" }).click()
  await expect(page.getByRole("status")).toContainText("Repas retiré")
})

test("asks for the date of what is risky, in two taps", async ({
  page,
}, testInfo) => {
  const name = `Rillettes ${testInfo.project.name}`
  await signInAsDefault(page)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un produit" })
  await form.getByRole("combobox", { name: "Ajouter un produit" }).fill(name)
  await form.getByLabel("Emplacement").selectOption("fridge")
  await form.getByRole("button", { name: "Ajouter", exact: true }).click()
  const fridge = page.getByRole("region", { name: "Réfrigérateur" })
  const row = fridge.getByRole("listitem").filter({ hasText: name })
  await expect(row.getByText("Date inconnue")).toBeVisible()

  await row.getByRole("button", { name: `Indiquer la date : ${name}` }).click()
  const question = row.getByRole("form", { name: /^Date sur l’emballage/ })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await question.getByRole("button", { pressed: false }).nth(3).click()
  await expect(row.getByText(/^À consommer jusqu’au /)).toBeVisible()
  const soon = page.getByRole("region", { name: "À consommer bientôt" })
  await expect(soon.getByText(name)).toBeVisible()
  await page.reload()
  await expect(row.getByText(/^À consommer jusqu’au /)).toBeVisible()
  await row.getByRole("button", { name: `Fini : ${name}` }).click()
  await expect(row).toHaveCount(0)
})

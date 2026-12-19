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

  // A staple is only bought once confirmed.
  await item.getByRole("button", { name: /^J’en ai d’habitude/ }).click()
  const toCheck = page.getByRole("region", { name: "À vérifier" })
  await expect(toCheck.getByText(ingredient)).toBeVisible()
  await expect(page.locator("summary", { hasText: ingredient })).toHaveCount(0)
  await toCheck
    .getByRole("button", { name: `À acheter : ${ingredient}` })
    .click()
  await expect(item.locator("summary")).toHaveText(/750\sg$/)
  await expect(toCheck.getByText(ingredient)).toHaveCount(0)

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

test("adds items by hand, and suggests them again", async ({
  page,
}, testInfo) => {
  const name = `Éponge zircon ${testInfo.project.name}`
  await signInAsDefault(page)
  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un article" })
  const row = page.locator("summary", { hasText: name })
  const remove = async () => {
    await row.click()
    await page.getByRole("button", { name: `Retirer : ${name}` }).click()
    await expect(page.getByRole("status")).toContainText(`Retiré : ${name}`)
    await expect(row).toHaveCount(0)
  }
  for (const quantity of ["2", "3"]) {
    await form.getByLabel("Ajouter un article").fill(name)
    await form.getByLabel("Quantité").fill(quantity)
    await form.getByLabel("Quantité").press("Enter")
    await expect(row).toHaveText(new RegExp(`${quantity}$`))
    await page.reload()
    await page.waitForLoadState("networkidle")
    await expect(row).toHaveText(new RegExp(`${quantity}$`))
    await remove()
    await page.getByRole("button", { name: "Annuler" }).click()
    await expect(row).toHaveText(new RegExp(`${quantity}$`))
    await remove()
  }
  await form.getByRole("button", { name: `Ajouter : ${name}` }).click()
  await expect(row).toHaveText(name)
  await expect(
    form.getByRole("button", { name: `Ajouter : ${name}` })
  ).toHaveCount(0)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await remove()
})

test("corrects, checks off and ends the shopping", async ({
  page,
}, testInfo) => {
  const suffix = testInfo.project.name
  const [tea, soap, rice] = ["Thé", "Savon", "Riz"].map(
    (name) => `${name} quartz ${suffix}`
  ) as [string, string, string]
  await signInAsDefault(page)
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill(`Riz nature ${suffix}`)
  await page.getByLabel("Nom", { exact: true }).fill(rice)
  await page.getByLabel("Quantité", { exact: true }).fill("300")
  await page.getByLabel("Unité", { exact: true }).selectOption("g")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
  await expect(page.getByText("Ajoutée", { exact: true })).toBeVisible()
  const open = async () => {
    await page.goto("/shopping")
    await page.waitForLoadState("networkidle")
  }
  await open()
  const form = page.getByRole("form", { name: "Ajouter un article" })
  for (const name of [tea, soap]) {
    await form.getByLabel("Ajouter un article").fill(name)
    await form.getByLabel("Ajouter un article").press("Enter")
    await expect(page.getByRole("status")).toContainText(name)
  }
  const row = (name: string) => page.locator("summary", { hasText: name })
  const box = (name: string) =>
    page.getByRole("checkbox", { name: `Pris : ${name}` })

  await row(rice).click()
  await page
    .getByRole("button", { name: `Modifier la quantité : ${rice}` })
    .click()
  const correct = page.getByRole("form", {
    name: `Modifier la quantité : ${rice}`,
  })
  await correct.getByLabel("Quantité").fill("1,5")
  await correct.getByLabel("Unité").selectOption("kg")
  await correct.getByRole("button", { name: "Enregistrer" }).click()
  await expect(row(rice)).toHaveText(/1,5\skg$/)
  await expect(page.getByText(/Calculé\s: 300\sg/)).toBeVisible()
  await page
    .getByRole("button", { name: `Retirer de la liste : ${rice}` })
    .click()
  await expect(row(rice)).toHaveCount(0)
  await page.getByRole("button", { name: `Remettre : ${rice}` }).click()
  await expect(row(rice)).toHaveText(/1,5\skg$/)

  // Two quick taps, kept after a reload.
  await box(rice).check()
  await box(tea).check()
  await expect(box(tea)).toBeChecked()
  await page.waitForLoadState("networkidle")
  await open()
  await expect(box(rice)).toBeChecked()
  await expect(box(tea)).toBeChecked()
  await expect(box(soap)).not.toBeChecked()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.getByRole("button", { name: "Courses terminées" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Terminer" })
    .click()
  await expect(page.getByRole("status")).toContainText("Courses terminées")
  await expect(row(rice)).toHaveCount(0)
  await expect(row(tea)).toHaveCount(0)
  await row(soap).click()
  await expect(page.getByText("Reste des dernières courses")).toBeVisible()
  await page.getByRole("button", { name: `Retirer : ${soap}` }).click()
  await expect(row(soap)).toHaveCount(0)
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  await page
    .getByRole("button", { name: `Modifier le repas : Riz nature ${suffix}` })
    .click()
  await expect(
    page.getByRole("link", { name: new RegExp(`Riz nature ${suffix}`) })
  ).toContainText("courses faites")
  await page.getByRole("button", { name: "Retirer" }).click()
  await expect(page.getByRole("status")).toContainText("Repas retiré")
})

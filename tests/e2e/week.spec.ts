import { expect, type Page, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

async function createRecipe(page: Page, title: string) {
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill(title)
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title)
}

test("plans a week", async ({ page }, testInfo) => {
  // Both devices share one database.
  const soup = `Soupe prévue (${testInfo.project.name})`
  const cake = `Gâteau prévu (${testInfo.project.name})`
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await signInAsDefault(page)
  await createRecipe(page, cake)
  await createRecipe(page, soup)

  // One tap from the recipe.
  await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
  await page.getByRole("link", { name: "Voir la semaine" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semaine")
  const undated = page.getByRole("region", { name: "Sans date" })
  await expect(undated.getByText(soup)).toBeVisible()
  await expect(page.getByText("Aujourd’hui")).toBeVisible()

  // On a day, for more people.
  const days = page.getByRole("region")
  const monday = page.getByRole("region", { name: /^Lundi/ })
  const tuesday = page.getByRole("region", { name: /^Mardi/ })
  await expect(days).toHaveCount(8)
  const change = page.getByRole("button", {
    name: `Modifier le repas : ${soup}`,
  })
  await change.click()
  // On a Monday, "Aujourd’hui" follows with no space: it starts in uppercase.
  const mondayName = /^Lundi \S+ \p{Ll}+/u.exec(
    (await monday.getByRole("heading").textContent()) ?? ""
  )?.[0]
  await page
    .getByLabel("Jour", { exact: true })
    .selectOption({ label: mondayName ?? "" })
  await page.getByRole("button", { name: "Une personne de plus" }).click()
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(monday.getByText(soup)).toBeVisible()
  await expect(monday.getByText("3 personnes")).toBeVisible()
  await expect(undated.getByText(soup)).toHaveCount(0)

  // Another meal, straight on its day.
  await tuesday.getByRole("link", { name: /^Ajouter un repas/ }).click()
  await page.getByRole("searchbox").fill(cake)
  await page.getByRole("button", { name: /^.?Gâteau prévu/ }).click()
  await expect(tuesday.getByText(cake)).toBeVisible()

  // Replaced: the day and the servings stay.
  await change.click()
  await page.getByRole("link", { name: "Remplacer" }).click()
  await page.getByRole("searchbox").fill(cake)
  await page.getByRole("button", { name: /^.?Gâteau prévu/ }).click()
  await expect(monday.getByText(cake)).toBeVisible()
  await expect(monday.getByText("3 personnes")).toBeVisible()

  // Still there after a reload, and not in the next week.
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(monday.getByText(cake)).toBeVisible()
  await page.getByRole("link", { name: "Semaine suivante" }).click()
  await expect(page.getByText(cake)).toHaveCount(0)
  await page.getByRole("link", { name: "Revenir à cette semaine" }).click()

  // Removed, put back, removed.
  for (const day of [monday, tuesday]) {
    await day.getByRole("button", { name: /^Modifier le repas/ }).click()
    await day.getByRole("button", { name: "Retirer" }).click()
    await expect(day.getByText(cake)).toHaveCount(0)
    await page.getByRole("button", { name: "Annuler" }).click()
    await expect(day.getByText(cake)).toBeVisible()
    await day.getByRole("button", { name: /^Modifier le repas/ }).click()
    await day.getByRole("button", { name: "Retirer" }).click()
    await expect(day.getByText(cake)).toHaveCount(0)
  }
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Recettes" })
    .click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recettes")
  expect(errors).toEqual([])
})

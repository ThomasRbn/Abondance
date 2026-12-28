import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("asks what is at home, without holding up the list", async ({
  page,
}, testInfo) => {
  const suffix = testInfo.project.name
  const [corn, lentils] = [`Maïs ${suffix}`, `Lentilles ${suffix}`]
  const title = `Salade complète ${suffix}`
  await signInAsDefault(page)
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill(title)
  await page.getByLabel("Nom", { exact: true }).fill(corn)
  await page.getByLabel("Quantité", { exact: true }).fill("200")
  await page.getByLabel("Unité", { exact: true }).selectOption("g")
  await page.getByRole("button", { name: "Ajouter un ingrédient" }).click()
  await page.getByLabel("Nom", { exact: true }).last().fill(lentils)
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await page.getByRole("button", { name: "Ajouter à la semaine" }).click()
  await expect(page.getByText("Ajoutée", { exact: true })).toBeVisible()
  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")

  const card = page.getByRole("region", { name: /^Vous en avez/ })
  const row = (name: string) => page.locator("summary", { hasText: name })
  const reach = async (name: string) => {
    const answer = card.getByRole("button", { name: `J’en ai : ${name}` })
    // Another test may have left something to ask about.
    for (let turn = 0; turn < 20 && !(await answer.isVisible()); turn++) {
      await card.getByRole("button", { name: "Plus tard" }).click()
    }
    return answer
  }
  await expect(row(corn)).toContainText("non vérifié")
  await reach(corn)
  await page.screenshot({ path: testInfo.outputPath("cards.png") })
  const have = await reach(corn)
  await have.click()
  await expect(row(corn)).toHaveCount(0)
  const home = page.getByRole("region", { name: "Déjà à la maison" })
  await expect(home.getByText(corn)).toBeVisible()

  // By mistake, then for good.
  await page.getByRole("button", { name: "Annuler" }).click()
  await expect(row(corn)).toContainText("non vérifié")
  await (await reach(corn)).click()
  await expect(home.getByText(corn)).toBeVisible()

  await reach(lentils)
  await card.getByRole("button", { name: `Non : ${lentils}` }).click()
  await expect(row(lentils)).toHaveText(/sans quantité$/)
  await expect(row(lentils)).not.toContainText("non vérifié")
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.getByRole("link", { name: "Réserve", exact: true }).click()
  const stock = page.getByRole("listitem").filter({ hasText: corn })
  await expect(stock.getByText("Entamé", { exact: true })).toBeVisible()

  // Leaves nothing for the next test.
  await stock.getByRole("button", { name: `Fini : ${corn}` }).click()
  await expect(page.getByRole("status")).toContainText(corn)
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  await page
    .getByRole("button", { name: `Modifier le repas : ${title}` })
    .click()
  await page.getByRole("button", { name: "Retirer" }).click()
  await expect(page.getByRole("status")).toContainText("Repas retiré")
})

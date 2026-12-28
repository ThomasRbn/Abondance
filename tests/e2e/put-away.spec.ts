import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("puts the shopping away", async ({ page }, testInfo) => {
  const suffix = testInfo.project.name
  const [oats, jam] = [`Avoine ${suffix}`, `Confiture ${suffix}`]
  await signInAsDefault(page)
  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un article" })
  for (const name of [oats, jam]) {
    await form.getByLabel("Ajouter un article").fill(name)
    await form.getByLabel("Quantité").fill("2")
    await form.getByLabel("Quantité").press("Enter")
    await expect(page.getByRole("status")).toContainText(name)
    await page.getByRole("checkbox", { name: `Pris : ${name}` }).check()
  }
  await page.getByRole("button", { name: "Courses terminées" }).click()
  await page.getByRole("button", { name: "Terminer", exact: true }).click()
  await expect(page.getByRole("status")).toContainText("Rangez-les")

  await page.getByRole("link", { name: "Réserve", exact: true }).click()
  await page.getByRole("link", { name: /à ranger$/ }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Ranger les courses"
  )
  await page.waitForLoadState("networkidle")
  const row = (name: string) => page.getByRole("listitem", { name })
  await row(oats).getByRole("button").click()
  await row(oats).getByLabel("Quantité", { exact: true }).fill("1,5")
  await row(oats).getByLabel("Unité").selectOption("kg")
  await row(jam).getByRole("button").click()
  await row(jam).getByLabel("Que faire").selectOption("missing")
  await expect(row(jam)).toContainText("à racheter")
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await page.getByRole("button", { name: "Ranger", exact: true }).click()
  await expect(page.getByText("C’est rangé.")).toBeVisible()

  await page.getByRole("link", { name: "Réserve" }).first().click()
  await expect(
    page.getByRole("listitem").filter({ hasText: oats })
  ).toContainText(/1,5\skg/)
  await expect(page.getByRole("link", { name: /à ranger$/ })).toHaveCount(0)

  // Leaves nothing for the next test.
  await page.getByRole("button", { name: `Fini : ${oats}` }).click()
  await page.getByRole("link", { name: "Courses", exact: true }).click()
  const again = page.locator("summary", { hasText: jam })
  await again.click()
  await expect(page.getByText("Reste des dernières courses")).toBeVisible()
  await page.getByRole("button", { name: `Retirer : ${jam}` }).click()
  await expect(again).toHaveCount(0)
})

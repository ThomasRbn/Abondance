import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("fills an online cart through an AI agent", async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  // Both devices share one database.
  const found = `Panais ${testInfo.project.name}`
  const missing = `Salsifis ${testInfo.project.name}`
  await signInAsDefault(page)

  await page.goto("/settings/store")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Enseigne").fill("Exemple Drive")
  await page.getByLabel("Adresse du site").fill("https://drive.example.com/")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page.getByText("Enregistré", { exact: true })).toBeVisible()

  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  for (const name of [found, missing]) {
    await page.getByRole("textbox", { name: "Ajouter un article" }).fill(name)
    await page.getByRole("button", { name: "Ajouter", exact: true }).click()
    await expect(page.getByText(`Ajouté : ${name}`)).toBeVisible()
  }
  await page.getByRole("link", { name: "Remplir un panier en ligne" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Panier en ligne"
  )
  await page.getByRole("button", { name: /^Préparer/ }).click()

  // As an agent would: what it needs is in the instructions.
  const field = page.getByLabel("Consigne", { exact: true })
  await expect(field).toHaveValue(new RegExp(missing))
  const prompt = await field.inputValue()
  const run = /"run": "([^"]+)"/.exec(prompt)?.[1]
  const item = (name: string) =>
    Number(new RegExp(`^(\\d+)\\. ${name}`, "m").exec(prompt)?.[1])
  const report = {
    format: "abondance-cart",
    run,
    lines: [
      {
        item: item(found),
        status: "added",
        product: "Panais extra",
        size: "1 kg",
        count: 2,
        price: 2.5,
        url: "https://drive.example.com/panais",
      },
      { item: item(missing), status: "missing", reason: "Rupture" },
    ],
  }
  await page
    .getByLabel("Compte rendu", { exact: true })
    .fill(`Voilà !\n\`\`\`json\n${JSON.stringify(report)}\n\`\`\``)
  await page.getByRole("button", { name: "Lire le compte rendu" }).click()
  await expect(
    page.getByRole("listitem", { name: found }).getByLabel("Produit")
  ).toHaveValue("Panais extra")
  await expect(page.getByText(/^Total\s: 5,00\s€$/)).toBeVisible()
  await page.getByRole("button", { name: "Enregistrer et cocher" }).click()
  await expect(page.getByText(/^Enregistré\. Les articles/)).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.getByRole("link", { name: "Courses" }).first().click()
  await expect(page.getByLabel(`Pris : ${found}`)).toBeChecked()
  await expect(page.getByLabel(`Pris : ${missing}`)).not.toBeChecked()

  // Still there to correct.
  await page.goto("/shopping/online")
  await expect(
    page.getByRole("listitem", { name: found }).getByLabel("Produit")
  ).toHaveValue("Panais extra")
  expect(errors).toEqual([])

  // Leaves nothing for the next test.
  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  await page.getByRole("button", { name: "Courses terminées" }).click()
  await page.getByRole("button", { name: "Terminer", exact: true }).click()
  await expect(page.getByText("Courses terminées.")).toBeVisible()
  // What was not bought stays on the list.
  await page.locator("summary", { hasText: missing }).click()
  await page.getByRole("button", { name: `Retirer : ${missing}` }).click()
  await expect(page.locator("summary", { hasText: missing })).toHaveCount(0)
})

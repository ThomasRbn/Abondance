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
  await row.getByRole("button", { name: "Enregistrer" }).click()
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

import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("saves the store and how to choose products", async ({ page }) => {
  await signInAsDefault(page)
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.getByRole("link", { name: "Courses en ligne" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Courses en ligne"
  )
  await page.getByLabel("Enseigne").fill("Exemple Drive")
  await page.getByLabel("Adresse du site").fill("drive.example.com/ville")
  await page.getByLabel("En premier").selectOption("organic")
  await page.getByLabel("Quantité un peu trop petite").selectOption("10")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page.getByText("Enregistré", { exact: true })).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(page.getByLabel("Adresse du site")).toHaveValue(
    "https://drive.example.com/ville"
  )
  await expect(page.getByLabel("En premier")).toHaveValue("organic")
  await expect(page.getByLabel("En dernier")).toHaveValue("price")

  // Leaves nothing for the next screen size.
  await page.getByLabel("Enseigne").fill("")
  await page.getByLabel("Adresse du site").fill("")
  await page.getByLabel("En premier").selectOption("price")
  await page.getByLabel("Quantité un peu trop petite").selectOption("20")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page.getByText("Enregistré", { exact: true })).toBeVisible()
})

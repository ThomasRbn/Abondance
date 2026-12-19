import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

test("never reads the server's own network", async ({ page, baseURL }) => {
  await signInAsDefault(page)
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByRole("link", { name: "Importer depuis un lien" }).click()
  const link = page.getByLabel("Lien de la recette")
  const read = page.getByRole("button", { name: "Importer la recette" })
  const alert = page.getByRole("alert")

  await link.fill("tarte aux pommes")
  await read.click()
  await expect(alert).toContainText("Ce n’est pas un lien.")

  for (const address of [baseURL ?? "", "http://localhost/", "192.168.1.1"]) {
    await link.fill(address)
    await read.click()
    await expect(alert).toContainText("n’est pas celle d’un site public")
    await link.fill("")
  }

  // Reserved: it exists nowhere.
  await link.fill("https://recette.invalid/tarte")
  await read.click()
  await expect(alert).toContainText("Le site ne répond pas.")
  await page
    .getByRole("link", { name: "Importer des captures d’écran" })
    .click()
  await expect(page).toHaveURL(/\/recipes\/import$/)
})

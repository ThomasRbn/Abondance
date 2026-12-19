import { expect, type Page, test } from "@playwright/test"
import sharp from "sharp"
import { fakeAiKey, startFakeAi } from "../../src/test/ai"
import { phonePhoto } from "../../src/test/photo"
import { signInAsDefault } from "./auth-helper"

let ai: Awaited<ReturnType<typeof startFakeAi>>
test.beforeAll(async () => {
  ai = await startFakeAi()
})
test.afterAll(() => ai.stop())

/** Puts the household back without AI, as the other tests expect it. */
async function removeAi(page: Page) {
  await page.goto("/settings/ai")
  await page.waitForLoadState("networkidle")
  const none = page.getByText("Aucun service pour l’instant.")
  if (await none.isVisible()) return
  await page
    .getByRole("button", { name: /^Supprimer / })
    .first()
    .click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer", exact: true })
    .click()
  await expect(none).toBeVisible()
}

test("imports a recipe from two photos", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await signInAsDefault(page)
  // A failed attempt may have left one.
  await removeAi(page)

  // Without AI, the page says what to do.
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByRole("link", { name: "Importer depuis des photos" }).click()
  await page.getByRole("link", { name: "Configurer l’IA" }).click()
  await expect(page).toHaveURL(/\/settings\/ai$/)
  await page.getByRole("button", { name: "Ajouter un service" }).click()
  await page.getByLabel("Adresse").fill(ai.url)
  await page.getByLabel("Clé API").fill(fakeAiKey)
  await page.getByRole("button", { name: "Enregistrer le service" }).click()
  const task = page.getByRole("form", { name: "Lire une recette en photo" })
  await task.getByLabel("Service").selectOption({ label: "Google Gemini" })
  await task.getByLabel("Modèle", { exact: true }).fill("good")
  await task.getByLabel("Modèle de secours (facultatif)").fill("")
  await task.getByRole("button", { name: "Enregistrer" }).click()
  await expect(task.getByText("Enregistré", { exact: true })).toBeVisible()

  await page.goto("/recipes/import")
  await page.waitForLoadState("networkidle")
  const photo = async (name: string, width: number, height: number) => ({
    name,
    mimeType: "image/jpeg",
    buffer: await phonePhoto({ width, height }),
  })
  await page
    .getByLabel("Choisir les photos de la recette")
    .setInputFiles([
      await photo("1.jpg", 600, 400),
      await photo("2.jpg", 3000, 1500),
    ])
  await page.getByRole("button", { name: "Tourner la page 1" }).click()
  await page.getByRole("button", { name: "Lire la recette" }).click()

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Vérifier la recette"
  )
  const zoom = page.getByRole("button", { name: "Agrandir la page 1" })
  const firstPage = zoom.locator("img")
  await expect(page.getByRole("button", { name: /^Agrandir/ })).toHaveCount(2)
  const width = (await firstPage.boundingBox())?.width ?? 0
  await zoom.click()
  await expect
    .poll(async () => (await firstPage.boundingBox())?.width)
    .toBeGreaterThan(width * 2.5)
  const sent = [
    ...JSON.stringify(ai.requests[0]?.body.messages).matchAll(
      /data:image\/webp;base64,([^"]+)/g
    ),
  ].map(([, data = ""]) => Buffer.from(data, "base64"))
  const sizes = []
  for (const data of sent) {
    const { width, height } = await sharp(data).metadata()
    sizes.push([width, height])
  }
  expect(sizes).toEqual([
    [400, 600],
    [2400, 1200],
  ])
  // Turned clockwise: the red left half is now at the top.
  const { data: top } = await sharp(sent[0])
    .extract({ left: 200, top: 50, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true })
  expect(top[0]).toBeGreaterThan(200)
  expect(top[2]).toBeLessThan(60)

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  // Leaving would lose the reading, even with nothing typed.
  page.once("dialog", (dialog) => void dialog.dismiss())
  await page.getByRole("link", { name: "Nouvelle recette" }).click()
  await expect(page).toHaveURL(/\/recipes\/import$/)

  const title = page.getByLabel("Titre", { exact: true })
  await expect(title).toHaveValue("Salade de lentilles")
  await title.fill("Salade importée")
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Salade importée"
  )
  await expect(page.getByText("lentilles", { exact: true })).toBeVisible()

  await removeAi(page)
  expect(errors).toEqual([])
})

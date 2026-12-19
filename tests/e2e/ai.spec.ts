import { expect, test } from "@playwright/test"
import { fakeAiKey, startFakeAi } from "../../src/test/ai"
import { signInAsDefault } from "./auth-helper"

let ai: Awaited<ReturnType<typeof startFakeAi>>
test.beforeAll(async () => {
  ai = await startFakeAi()
})
test.afterAll(() => ai.stop())

test("sets up an AI, tests it, then goes back to none", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  // What the server sends back, to look for the key.
  const answers: Promise<string>[] = []
  page.on("response", (response) => {
    if (response.url().includes("/_serverFn/")) {
      answers.push(response.text().catch(() => ""))
    }
  })

  await signInAsDefault(page)
  await page.goto("/settings")
  await page.getByRole("link", { name: "Intelligence artificielle" }).click()
  await expect(page).toHaveURL(/\/settings\/ai$/)
  await page.waitForLoadState("networkidle")

  await page.getByRole("button", { name: "Ajouter un service" }).click()
  await page.getByLabel("Type").selectOption("other")
  await page.getByLabel("Nom").fill("Fausse IA")
  await page.getByLabel("Adresse").fill(ai.url)
  await page.getByLabel("Clé API").fill(fakeAiKey)
  await page.getByRole("button", { name: "Enregistrer le service" }).click()
  await expect(page.getByText("Clé enregistrée")).toBeVisible()

  const task = page.getByRole("form", { name: "Lire une recette en photo" })
  await task.getByLabel("Service").selectOption({ label: "Fausse IA" })
  await task.getByLabel("Modèle", { exact: true }).fill("good")
  await task.getByLabel("Modèle de secours (facultatif)").fill("limited")
  await task.getByRole("button", { name: "Enregistrer" }).click()
  await expect(task.getByText("Enregistré", { exact: true })).toBeVisible()
  await task.getByRole("button", { name: "Tester" }).click()
  await expect(task.getByRole("listitem")).toHaveText([
    /^good.: tout fonctionne\.$/,
    /^limited.: La limite du service est atteinte\..*Quota exceeded$/,
  ])

  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(task.getByLabel("Modèle", { exact: true })).toHaveValue("good")
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ])
  expect(size[0]).toBeLessThanOrEqual(size[1] ?? 0)

  await page.getByRole("button", { name: "Supprimer Fausse IA" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer", exact: true })
    .click()
  await expect(page.getByText("Aucun service pour l’instant.")).toBeVisible()
  await expect(task).toHaveCount(0)

  expect((await Promise.all(answers)).join()).not.toContain(fakeAiKey)
  expect(errors).toEqual([])
})

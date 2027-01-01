import { expect, type Page, test } from "@playwright/test"
import sharp from "sharp"
import { fakeAiKey, startFakeAi } from "../../src/test/ai"
import { samplePdf } from "../../src/test/pdf"
import { phonePhoto } from "../../src/test/photo"
import { signInAsDefault } from "./auth-helper"

let ai: Awaited<ReturnType<typeof startFakeAi>>
test.beforeAll(async () => {
  ai = await startFakeAi()
})
test.afterAll(() => ai.stop())

const knownIngredient = "Zalantine"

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

/** Adds the fake AI, from the settings page. */
async function addAi(page: Page, model = "good", fallback = "") {
  await page.getByRole("button", { name: "Ajouter un service" }).click()
  await page.getByLabel("Adresse").fill(ai.url)
  await page.getByLabel("Clé API").fill(fakeAiKey)
  await page.getByRole("button", { name: "Enregistrer le service" }).click()
  const task = page.getByRole("form", { name: "Lire une recette en photo" })
  await task.getByLabel("Service").selectOption({ label: "Google Gemini" })
  await task.getByLabel("Modèle", { exact: true }).fill(model)
  await task.getByLabel("Modèle de secours (facultatif)").fill(fallback)
  await task.getByRole("button", { name: "Enregistrer" }).click()
  await expect(task.getByText("Enregistré", { exact: true })).toBeVisible()
}

/** The images the AI was last asked to read. */
function lastSent(): Buffer[] {
  const messages = JSON.stringify(ai.requests.at(-1)?.body.messages)
  return [...messages.matchAll(/data:image\/webp;base64,([^"]+)/g)].map(
    ([, data = ""]) => Buffer.from(data, "base64")
  )
}

test("imports a recipe from two photos", async ({ page }, testInfo) => {
  // Both devices share one database.
  const imported = `Salade importée (${testInfo.project.name})`
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await signInAsDefault(page)
  // A failed attempt may have left one.
  await removeAi(page)

  // A recipe whose ingredient the catalog knows.
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Titre", { exact: true }).fill("Salade de base")
  await page.getByLabel("Nom", { exact: true }).fill(knownIngredient)
  await page.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/)

  // Without AI, the page says what to do.
  await page.goto("/recipes/new")
  await page.waitForLoadState("networkidle")
  await page.getByRole("link", { name: "Importer depuis des photos" }).click()
  await page.getByRole("link", { name: "Configurer l’IA" }).click()
  await expect(page).toHaveURL(/\/settings\/ai$/)
  await addAi(page)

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

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("À vérifier")
  const zoom = page.getByRole("button", { name: "Agrandir la page 1" })
  const firstPage = zoom.locator("img")
  await expect(page.getByRole("button", { name: /^Agrandir/ })).toHaveCount(2)
  const width = (await firstPage.boundingBox())?.width ?? 0
  await zoom.click()
  await expect
    .poll(async () => (await firstPage.boundingBox())?.width)
    .toBeGreaterThan(width * 2.5)
  const sent = lastSent()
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

  // The reading is kept: it can be finished later.
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}\/review$/)
  const reviewUrl = page.url()
  const title = page.getByLabel("Titre", { exact: true })
  await expect(title).toHaveValue("Salade de lentilles")
  await title.fill(imported)
  await page.getByRole("button", { name: "Finir plus tard" }).click()
  const toReview = page.getByRole("region", { name: "Recettes à vérifier" })
  const link = toReview.getByRole("link", { name: imported })
  await expect(link).toBeVisible()
  await expect(page.getByRole("link", { name: imported })).toHaveCount(1)
  // It opens nowhere else before it is approved.
  for (const path of ["", "/edit"]) {
    await page.goto(reviewUrl.replace("/review", path))
    await expect(page).toHaveURL(reviewUrl)
  }
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await link.click()

  // The catalog already knows this one under a shorter name.
  const name = page.getByLabel("Nom", { exact: true }).first()
  await name.fill(`${knownIngredient} très fraîche`)
  await page
    .getByRole("button", { name: `Utiliser « ${knownIngredient} »` })
    .click()
  await expect(name).toHaveValue(knownIngredient)

  // "5 kg of salt".
  const salt = page.getByRole("group", { name: "Ingrédient 4" })
  await salt.getByLabel("Quantité").fill("5")
  await salt.getByLabel("Unité").selectOption("kg")
  await expect(salt.getByText("Valeur inhabituelle.")).toBeVisible()
  await salt.getByLabel("Quantité").fill("0,005")
  await expect(salt.getByText("Valeur inhabituelle.")).toHaveCount(0)
  await page.getByRole("button", { name: "Approuver" }).click()
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(imported)
  await page.getByText("Pages d’origine").click()
  await expect(page.getByRole("button", { name: /^Agrandir/ })).toHaveCount(2)
  await page.goto(reviewUrl)
  await expect(page).toHaveURL(reviewUrl.replace("/review", ""))
  await page.goto("/")
  await expect(page.getByRole("link", { name: imported })).toHaveCount(1)
  await expect(link).toHaveCount(0)

  await removeAi(page)
  expect(errors).toEqual([])
})

test("reads again, and only takes what is chosen", async ({ page }) => {
  await signInAsDefault(page)
  await removeAi(page)
  await addAi(page, "good", "wrong-unit")
  await page.goto("/recipes/import")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Choisir les photos de la recette").setInputFiles({
    name: "1.jpg",
    mimeType: "image/jpeg",
    buffer: await phonePhoto(),
  })
  await page.getByRole("button", { name: "Lire la recette" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("À vérifier")

  // Corrected, and not saved yet.
  const title = page.getByLabel("Titre", { exact: true })
  await title.fill("Ma salade")
  const again = page.getByRole("region", { name: "Relire les pages" })
  await expect(again.getByLabel("Modèle")).toHaveValue("wrong-unit")
  await again.getByRole("button", { name: "Relire" }).click()
  const compared = page.getByRole("region", { name: "Nouvelle lecture" })
  await expect(compared).toBeVisible({ timeout: 15_000 })
  expect(ai.requests.at(-1)?.body.model).toBe("wrong-unit")
  await expect(title).toHaveValue("Ma salade")
  await expect(compared.getByRole("listitem")).toHaveCount(2)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  const unit = page
    .getByRole("group", { name: "Ingrédient 3" })
    .getByLabel("Unité")
  await expect(unit).toHaveValue("tbsp")
  await compared.getByRole("button", { name: "Reprendre : huile" }).click()
  await expect(unit).toHaveValue("cl")
  await expect(title).toHaveValue("Ma salade")
  await compared.getByRole("button", { name: "Annuler" }).click()
  await expect(unit).toHaveValue("tbsp")

  // It waits with the recipe, until it is closed.
  const url = page.url()
  await page.getByRole("button", { name: "Finir plus tard" }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto(url)
  await page.waitForLoadState("networkidle")
  await expect(compared.getByRole("listitem")).toHaveCount(2)
  await compared.getByRole("button", { name: "Fermer la comparaison" }).click()
  await expect(again).toBeVisible()
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(again).toBeVisible()
  await expect(compared).toHaveCount(0)

  await page.getByRole("button", { name: "Supprimer la recette" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer" })
    .click()
  await expect(page).toHaveURL(/\/$/)
  await removeAi(page)
})

test("reads in the background, and tries again", async ({ page }) => {
  await signInAsDefault(page)
  await removeAi(page)
  await addAi(page, "slow")
  const send = async () => {
    await page.goto("/recipes/import")
    await page.waitForLoadState("networkidle")
    await page.getByLabel("Choisir les photos de la recette").setInputFiles({
      name: "1.jpg",
      mimeType: "image/jpeg",
      buffer: await phonePhoto(),
    })
    await page.getByRole("button", { name: "Lire la recette" }).click()
  }
  const imports = page.getByRole("region", {
    name: "Recettes en cours de lecture",
  })
  const toReview = page
    .getByRole("region", { name: "Recettes à vérifier" })
    .getByRole("link", { name: "Salade de lentilles" })

  await page.goto("/")
  const before = await toReview.count()
  await send()
  await page.getByRole("button", { name: "Continuer en arrière-plan" }).click()
  await expect(page).toHaveURL(/\/$/)
  // The page follows by itself.
  await expect(toReview).toHaveCount(before + 1, { timeout: 15_000 })
  await expect(imports).toHaveCount(0)

  // At a limit, the queue waits, and goes on when asked.
  await removeAi(page)
  await addAi(page, "limited")
  await send()
  await expect(page).toHaveURL(/\/$/)
  await expect(imports.getByText(/Nouvel essai dans/)).toBeVisible()
  await removeAi(page)
  await addAi(page)
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await imports.getByRole("button", { name: /^Réessayer/ }).click()
  await expect(toReview).toHaveCount(before + 2, { timeout: 15_000 })

  for (let left = before + 2; left > before; left--) {
    await toReview.first().click()
    await page.getByRole("button", { name: "Supprimer la recette" }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Supprimer" })
      .click()
    await expect(toReview).toHaveCount(left - 1)
  }
  await removeAi(page)
})

test("reads the pages of a PDF", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (message) => {
    // Playwright says that it blocks the service worker, as we asked.
    if (message.text().startsWith("Service Worker registration blocked")) return
    if (message.type() !== "log") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await signInAsDefault(page)
  await removeAi(page)
  await addAi(page)

  await page.goto("/recipes/import")
  await page.waitForLoadState("networkidle")
  const choosePdf = (buffer: Buffer) =>
    page
      .getByLabel("Choisir le PDF de la recette")
      .setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer })
  const turn = page.getByRole("button", { name: /^Tourner la page/ })
  await choosePdf(Buffer.from("not a PDF"))
  await expect(page.getByText("Ce PDF n’a pas pu être ouvert.")).toBeVisible()
  // pdf.js warns about that one. From here on, a warning is a missing file.
  errors.length = 0
  const dropped = await page.evaluateHandle(
    (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], "b.pdf", { type: "application/pdf" }))
      return data
    },
    samplePdf(["Tarte", ""]).toString("base64")
  )
  const main = page.getByRole("heading", { level: 1 })
  await main.dispatchEvent("dragover", { dataTransfer: dropped })
  await expect(page.getByText("Déposez les pages ici")).toBeVisible()
  await main.dispatchEvent("drop", { dataTransfer: dropped })
  await expect(turn).toHaveCount(2)
  await page.getByRole("button", { name: "Lire la recette" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("À vérifier")

  const sent = lastSent()
  expect(sent).toHaveLength(2)
  const darkest = async (image: Buffer | undefined) => {
    const top = { left: 100, top: 100, width: 1400, height: 900 }
    const { channels } = await sharp(
      await sharp(image).extract(top).toBuffer()
    ).stats()
    return Math.max(...channels.map(({ min }) => min))
  }
  // The title, in a font that is not in the PDF: only on the first page.
  expect(await darkest(sent[0])).toBeLessThan(60)
  expect(await darkest(sent[1])).toBeGreaterThan(240)
  for (const image of sent) {
    const { width, height } = await sharp(image).metadata()
    expect([width, height]).toEqual([1696, 2400])
    // The scanned picture.
    const [red = 0, green = 255] = await sharp(image)
      .extract({ left: 800, top: 1800, width: 1, height: 1 })
      .raw()
      .toBuffer()
    expect(red).toBeGreaterThan(180)
    expect(green).toBeLessThan(80)
  }

  await page.getByRole("button", { name: "Supprimer" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer" })
    .click()
  await expect(page).toHaveURL(/\/$/)
  await removeAi(page)
  expect(errors).toEqual([])
})

test("proposes the date on a package from its photo", async ({
  page,
}, testInfo) => {
  const name = `Terrine ${testInfo.project.name}`
  await signInAsDefault(page)
  await removeAi(page)
  await addAi(page)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un produit" })
  await form.getByRole("combobox", { name: "Ajouter un produit" }).fill(name)
  await form.getByLabel("Emplacement").selectOption("fridge")
  await form.getByRole("button", { name: "Ajouter", exact: true }).click()
  const row = page.getByRole("listitem").filter({ hasText: name })
  await row.getByRole("button", { name: `Indiquer la date : ${name}` }).click()
  const picker = page.waitForEvent("filechooser")
  await row.getByRole("button", { name: "Lire la date en photo" }).click()
  await (await picker).setFiles({
    name: "date.jpg",
    mimeType: "image/jpeg",
    buffer: await phonePhoto(),
  })
  await expect(row.getByText(/05\/01\/31/)).toBeVisible()
  await expect(row.getByLabel("Autre date")).toHaveValue("2031-01-05")
  // Nothing is saved until someone has checked it.
  await expect(row.getByText("Date inconnue")).toBeVisible()
  await row.getByRole("button", { name: "Enregistrer", exact: true }).click()
  await expect(row.getByText(/^À consommer jusqu’au .*2031/)).toBeVisible()
  await row.getByRole("button", { name: `Fini : ${name}` }).click()
  await removeAi(page)
})

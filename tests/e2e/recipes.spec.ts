import { expect, type Page, test } from "@playwright/test"
import { phonePhoto } from "../../src/test/photo"
import { signInAsDefault } from "./auth-helper"

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 })
const save = (page: Page) =>
  page.getByRole("button", { name: "Enregistrer" }).click()

async function open(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
}

async function createRecipe(page: Page, title: string) {
  await open(page, "/recipes/new")
  await page.getByLabel("Titre").fill(title)
  await save(page)
  await expect(heading(page)).toHaveText(title)
  await page.waitForLoadState("networkidle")
  return page.url()
}

test.beforeEach(async ({ page, context }) => {
  await context.clearCookies()
  await context.addCookies([
    { name: "PARAGLIDE_LOCALE", value: "fr", url: "http://127.0.0.1" },
  ])
  await signInAsDefault(page)
})

test("enters, edits and deletes a complete recipe", async ({
  page,
}, testInfo) => {
  const errors = watchErrors(page)
  const title = `Soupe de courge ${testInfo.project.name}`

  await page.getByRole("link", { name: "Ajouter une recette" }).click()
  await expect(heading(page)).toHaveText("Nouvelle recette")
  await expect(page.getByLabel("Personnes", { exact: true })).toHaveValue("2")
  await page.getByLabel("Titre").fill(title)
  await page.getByLabel("Personnes", { exact: true }).fill("4")
  await page.getByLabel("Temps total (min)").fill("75")
  await page.getByLabel("Appareil", { exact: true }).fill("Robot cuiseur")
  await page.getByLabel("Source").fill("https://www.example.com/soupe")

  const first = page.getByRole("group", { name: "Ingrédient 1" }).first()
  await first.getByLabel("Quantité").fill("1,5")
  await first.getByLabel("Unité").selectOption("kg")
  await first.getByLabel("Nom").fill("Courge")
  await first.getByLabel("Nom").press("Enter")
  await expect(
    page.getByRole("group", { name: "Ingrédient 2" }).getByLabel("Nom")
  ).toBeFocused()
  await page.keyboard.type("Sel")
  await page
    .getByRole("group", { name: "Ingrédient 2" })
    .getByLabel("Unité")
    .selectOption("pinch")

  const step = page.getByRole("group", { name: "Étape 1" })
  await step.getByLabel("Que faire ?").fill("Cuire la courge.\nMixer.")
  await step.getByRole("button", { name: "Réglages de l’appareil" }).click()
  await step.getByLabel("Température (°C)").fill("100")
  await step.getByLabel("Vitesse").fill("2")
  await step.getByLabel("Minutes").fill("5")
  await save(page)

  await expect(heading(page)).toHaveText(title)
  await expect(page.getByText(/1.h.15.min · 4 personnes/)).toBeVisible()
  await expect(page.getByRole("link", { name: "example.com" })).toHaveAttribute(
    "href",
    "https://www.example.com/soupe"
  )
  const ingredients = page.getByRole("region", { name: "Ingrédients" })
  await expect(ingredients.getByRole("listitem")).toHaveText([
    /Courge1,5.kg/,
    /Selpincée/,
  ])
  await expect(
    page
      .getByRole("list", { name: "Réglages de l’appareil" })
      .getByRole("listitem")
  ).toHaveText([/100.°C/, "vitesse 2", /5.min/])

  // Cooking for fewer people changes what is shown, not the recipe.
  const less = page.getByRole("button", { name: "Une personne de moins" })
  await less.click()
  await less.click()
  await expect(ingredients.getByText("2 personnes")).toBeVisible()
  await expect(ingredients.getByRole("listitem")).toHaveText([
    /Courge750.g/,
    /Selpincée/,
  ])

  // Rendered by the server, the page is the same.
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(ingredients.getByRole("listitem")).toHaveText([
    /Courge1,5.kg/,
    /Selpincée/,
  ])

  await page.getByRole("link", { name: "Modifier" }).click()
  await expect(heading(page)).toHaveText("Modifier la recette")
  await page.waitForLoadState("networkidle")
  await expect(page.getByLabel("Quantité").first()).toHaveValue("1,5")
  await page.getByLabel("Personnes", { exact: true }).fill("6")
  await page.getByRole("button", { name: "Retirer : Ingrédient 2" }).click()
  await save(page)
  await expect(heading(page)).toHaveText(title)
  await expect(ingredients.getByText("6 personnes")).toBeVisible()
  await expect(ingredients.getByRole("listitem")).toHaveCount(1)

  // Editing right away starts from what was just saved.
  await page.getByRole("link", { name: "Modifier" }).click()
  await expect(page.getByLabel("Personnes", { exact: true })).toHaveValue("6")
  await page.getByLabel("Personnes", { exact: true }).fill("8")
  await save(page)
  await expect(ingredients.getByText("8 personnes")).toBeVisible()

  await page.getByRole("button", { name: "Supprimer la recette" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText(title)
  await dialog.getByRole("button", { name: "Annuler" }).click()
  await expect(dialog).toBeHidden()
  await expect(heading(page)).toHaveText(title)

  const address = page.url()
  await page.getByRole("button", { name: "Supprimer la recette" }).click()
  await dialog.getByRole("button", { name: "Supprimer" }).click()
  await expect(heading(page)).toHaveText("Recettes")
  await expect(page.getByRole("link", { name: title })).toHaveCount(0)
  expect(errors).toEqual([])

  const response = await page.goto(address)
  expect(response?.status()).toBe(404)
  await expect(heading(page)).toHaveText("Page introuvable")
})

test("finds a recipe with a search and filters, and keeps them", async ({
  page,
}, testInfo) => {
  const errors = watchErrors(page)
  // The tests share one household: a word of its own keeps others out.
  const word = `zephyr${testInfo.project.name}`
  const add = async (name: string, minutes: string, ingredient: string) => {
    await open(page, "/recipes/new")
    await page.getByLabel("Titre").fill(`${name} ${word}`)
    await page.getByLabel("Temps total (min)").fill(minutes)
    await page.getByLabel("Appareil", { exact: true }).fill("Four à pain")
    await page.getByLabel("Nom").fill(ingredient)
    await save(page)
    await expect(heading(page)).toHaveText(`${name} ${word}`)
  }
  await add("Gâteau", "20", "Crème fraîche")
  await add("Tarte", "50", "Crème fraîche")
  await add("Salade", "10", "Laitue")

  await page.getByRole("link", { name: "Recettes" }).click()
  await page.waitForLoadState("networkidle")
  const cards = page.getByRole("listitem")
  const search = page.getByRole("searchbox")
  await search.fill(`CREME ${word}`)
  await expect(cards).toHaveText([/Gâteau/, /Tarte/])
  await expect(page.getByText("2 recettes")).toBeVisible()
  await page.getByLabel("Appareil").selectOption("Four à pain")
  await page.getByLabel("Temps").selectOption({ value: "30" })
  await expect(cards).toHaveText([/Gâteau/])

  await cards.getByRole("link").click()
  await expect(heading(page)).toHaveText(`Gâteau ${word}`)
  await page.getByRole("link", { name: "Recettes" }).click()
  await expect(search).toHaveValue(`CREME ${word}`)
  await expect(cards).toHaveText([/Gâteau/])

  await search.fill(`laitue creme ${word}`)
  await expect(page.getByText("Aucune recette ne correspond.")).toBeVisible()
  await expect(cards).toHaveCount(0)
  await page.getByRole("button", { name: "Tout effacer" }).click()
  await expect(search).toBeFocused()
  await expect(page.getByRole("link", { name: `Tarte ${word}` })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
  ).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test("adds a photo, notes and a favorite, then removes them", async ({
  page,
}, testInfo) => {
  const errors = watchErrors(page)
  const title = `Flan ${testInfo.project.name}`
  const address = await createRecipe(page, title)

  const photo = page.getByRole("img", { name: /^Photo du plat/ })
  const picker = page.getByLabel("Choisir une photo du plat")
  const shown = () =>
    photo.evaluate((image: HTMLImageElement) => image.naturalWidth)
  await picker.setInputFiles({
    name: "plat.jpg",
    mimeType: "image/jpeg",
    buffer: await phonePhoto(),
  })
  await expect(photo).toBeVisible()
  await expect.poll(shown).toBeGreaterThan(0)
  const first = await photo.getAttribute("src")

  await page.getByRole("button", { name: "Favori" }).click()
  await expect(page.getByRole("button", { name: "Favori" })).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    page.getByRole("button", { name: "Favori" })
  ).not.toHaveAttribute("aria-disabled", "true")
  await page.getByRole("link", { name: "Modifier" }).click()
  await page.getByLabel("Notes").fill("Moins de sucre.\n<b>Parfait</b>")
  await save(page)
  await expect(page.getByRole("region", { name: "Notes" })).toContainText(
    "<b>Parfait</b>"
  )
  // Saving the recipe kept the photo and the favorite.
  await page.reload()
  await page.waitForLoadState("networkidle")
  await expect(photo).toHaveAttribute("src", first ?? "")
  await expect(page.getByRole("button", { name: "Favori" })).toHaveAttribute(
    "aria-pressed",
    "true"
  )

  await page.getByRole("link", { name: "Recettes" }).click()
  await page.getByRole("button", { name: "Favoris" }).click()
  const card = page.getByRole("link", { name: title })
  await expect(card.getByRole("img", { name: "Favori" })).toBeVisible()
  await expect
    .poll(() =>
      card
        .locator('img[src$="/small"]')
        .evaluate((image: HTMLImageElement) => image.naturalWidth)
    )
    .toBeGreaterThan(0)
  await page.getByRole("button", { name: "Tout effacer" }).click()
  await card.click()
  await expect(heading(page)).toHaveText(title)
  await page.waitForLoadState("networkidle")

  // A refused file says why, and keeps the photo.
  expect(errors).toEqual([])
  await picker.setInputFiles({
    name: "plat.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("not a photo"),
  })
  await expect(page.getByText(/n’est pas une photo lisible/)).toBeVisible()
  await expect(photo).toBeVisible()

  page.once("dialog", (dialog) => dialog.accept())
  await page.getByRole("button", { name: "Retirer la photo" }).click()
  await expect(photo).toBeHidden()
  await expect(
    page.getByRole("button", { name: "Ajouter une photo" })
  ).toBeVisible()
  const answer = await page.request.get(first ?? "")
  expect(answer.status()).toBe(404)

  await open(page, address)
  await page.getByRole("button", { name: "Favori" }).click()
  await expect(page.getByRole("button", { name: "Favori" })).toHaveAttribute(
    "aria-pressed",
    "false"
  )
})

test("exports a recipe, then imports it without overwriting", async ({
  page,
}, testInfo) => {
  const errors = watchErrors(page)
  const title = `Tarte à l’oignon ${testInfo.project.name}`
  const address = await createRecipe(page, title)
  await page.getByLabel("Choisir une photo du plat").setInputFiles({
    name: "plat.jpg",
    mimeType: "image/jpeg",
    buffer: await phonePhoto(),
  })
  const photo = page.getByRole("img", { name: /^Photo du plat/ })
  await expect(photo).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Exporter la recette" }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(
    `abondance-tarte-a-l-oignon-${testInfo.project.name}.json`
  )
  const path = await file.path()

  // Gone, then back at the same address with its photo.
  await page.getByRole("button", { name: "Supprimer la recette" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer" })
    .click()
  await expect(heading(page)).toHaveText("Recettes")
  await page.getByRole("link", { name: "Réglages" }).click()
  await page.getByRole("link", { name: "Exporter et importer" }).click()
  await expect(heading(page)).toHaveText("Exporter et importer")
  await page.waitForLoadState("networkidle")
  const picker = page.getByLabel("Choisir un fichier").first()
  await picker.setInputFiles(path)
  await page.getByRole("button", { name: "Importer 1 recette" }).click()
  await expect(page.getByText(/^Importées.: 1 recette\.$/)).toBeVisible()
  await open(page, address)
  await expect(heading(page)).toHaveText(title)
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)

  // Changed since the export: kept, unless told otherwise.
  await page.getByRole("link", { name: "Modifier" }).click()
  await page.getByLabel("Notes").fill("Ajouté depuis")
  await save(page)
  await expect(page.getByRole("region", { name: "Notes" })).toBeVisible()
  await open(page, "/recipes/transfer")
  await picker.setInputFiles(path)
  const start = page.getByRole("button", { name: /^Importer \d/ })
  await expect(start).toHaveAttribute("aria-disabled", "true")
  await page.getByLabel(title).last().selectOption("replace")
  await expect(page.getByText(/perdront leur contenu actuel/)).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
  ).toBeLessThanOrEqual(0)
  await start.click()
  await expect(page.getByText(/^Importées.: 1 recette\.$/)).toBeVisible()
  await open(page, address)
  await expect(heading(page)).toHaveText(title)
  await expect(page.getByRole("region", { name: "Notes" })).toHaveCount(0)
  expect(errors).toEqual([])
})

test("does not overwrite someone else's change", async ({ page, context }) => {
  const address = await createRecipe(page, "Gratin partagé")
  await open(page, `${address}/edit`)

  const other = await context.newPage()
  await open(other, `${address}/edit`)
  await other.getByLabel("Titre").fill("Gratin de Marie")
  await save(other)
  await expect(heading(other)).toHaveText("Gratin de Marie")

  await page.getByLabel("Titre").fill("Gratin de Thomas")
  await save(page)
  await expect(
    page.getByText(/modifié cette recette entre-temps/)
  ).toBeVisible()
  await expect(page.getByLabel("Titre")).toHaveValue("Gratin de Thomas")
  await other.reload()
  await expect(heading(other)).toHaveText("Gratin de Marie")
})

test("asks before losing what was typed", async ({ page }) => {
  await open(page, "/recipes/new")
  await page.getByLabel("Titre").fill("Brouillon")
  page.once("dialog", (dialog) => dialog.dismiss())
  await page.getByRole("link", { name: "Recettes" }).click()
  await expect(page.getByLabel("Titre")).toHaveValue("Brouillon")
  page.once("dialog", (dialog) => dialog.accept())
  await page.getByRole("link", { name: "Recettes" }).click()
  await expect(heading(page)).toHaveText("Recettes")
})

test("keeps the form when the server cannot be reached", async ({ page }) => {
  await open(page, "/recipes/new")
  await page.getByLabel("Titre").fill("Hors ligne")
  await page.route("**/_serverFn/**", (route) => route.abort())
  await save(page)
  await expect(page.getByText(/L’enregistrement a échoué/)).toBeVisible()
  await page.unroute("**/_serverFn/**")
  await save(page)
  await expect(heading(page)).toHaveText("Hors ligne")
})

test("shows hostile text as text and never scrolls sideways", async ({
  page,
}) => {
  const errors = watchErrors(page)
  const title = `<img src=x onerror=alert(1)>${"W".repeat(150)}`
  await open(page, "/recipes/new")
  await page.getByLabel("Titre").fill(title)
  await page.getByLabel("Source").fill("javascript:alert(1)")
  await page.getByLabel("Nom").fill("M".repeat(200))
  const width = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
  expect(await width()).toBeLessThanOrEqual(0)
  await save(page)
  await expect(heading(page)).toHaveText(title)
  await expect(page.getByRole("link", { name: /javascript/ })).toHaveCount(0)
  expect(await width()).toBeLessThanOrEqual(0)
  await page.getByRole("link", { name: "Recettes" }).click()
  await expect(heading(page)).toHaveText("Recettes")
  expect(await width()).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test("requires an account to read or change recipes", async ({
  page,
  browser,
}) => {
  const address = await createRecipe(page, "Recette privée")
  await page.getByRole("link", { name: "Modifier" }).click()
  await page.waitForLoadState("networkidle")
  const sent = page.waitForRequest(
    (r) => r.url().includes("/_serverFn/") && r.method() === "POST"
  )
  await page.getByLabel("Personnes", { exact: true }).fill("9")
  await save(page)
  const request = await sent

  const stranger = await browser.newContext()
  try {
    const headers = await request.allHeaders()
    const answer = await stranger.request.post(request.url(), {
      data: request.postData() ?? "",
      headers: Object.fromEntries(
        Object.entries(headers).filter(
          ([name]) => !name.startsWith(":") && name !== "cookie"
        )
      ),
    })
    expect(answer.status()).toBe(401)
    const view = await stranger.request.get(address, { maxRedirects: 0 })
    expect(view.status()).toBe(307)
    expect(await view.text()).not.toContain("Recette privée")
  } finally {
    await stranger.close()
  }
})

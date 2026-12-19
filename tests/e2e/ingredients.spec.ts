import { expect, type Page, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

const heading = (page: Page) => page.getByRole("heading", { level: 1 })
const save = (page: Page) =>
  page.getByRole("button", { name: "Enregistrer" }).click()

async function open(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
}

async function createRecipe(page: Page, title: string, names: string[]) {
  await open(page, "/recipes/new")
  await page.getByLabel("Titre").fill(title)
  for (const [index, name] of names.entries()) {
    const row = page.getByRole("group", { name: `Ingrédient ${index + 1}` })
    await row.getByLabel("Nom").fill(name)
    await row.getByLabel("Nom").press("Enter")
  }
  await save(page)
  await expect(heading(page)).toHaveText(title)
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test.beforeEach(async ({ page, context }) => {
  await context.clearCookies()
  await context.addCookies([
    { name: "PARAGLIDE_LOCALE", value: "fr", url: "http://127.0.0.1" },
  ])
  await signInAsDefault(page)
})

test("files, completes and merges the ingredients of recipes", async ({
  page,
}, testInfo) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  // Both browsers share one household.
  const tag = testInfo.project.name
  const [onion, yellow] = [`Oignon ${tag}`, `Oignons jaunes ${tag}`]
  await createRecipe(page, `Soupe ${tag}`, [onion])
  await createRecipe(page, `Tarte ${tag}`, [yellow])

  await open(page, "/settings")
  await page.getByRole("link", { name: "Ingrédients et rayons" }).click()
  await expect(heading(page)).toHaveText("Ingrédients et rayons")
  expect(await overflow(page)).toBeLessThanOrEqual(0)

  // Filed from the list, in one go.
  await page.getByLabel(`Rayon de ${onion}`).selectOption("produce")
  const produce = page.getByRole("region", { name: "Fruits et légumes" })
  await expect(produce.getByRole("link", { name: onion })).toBeVisible()
  await expect(page.getByLabel(`Rayon de ${onion}`)).toHaveCount(0)

  await page.getByLabel("Chercher un ingrédient").fill(`OIGNON ${tag}`)
  await expect(page.getByRole("link", { name: yellow })).toHaveCount(0)
  await page.getByRole("link", { name: onion }).click()
  await expect(heading(page)).toHaveText(onion)
  await page.waitForLoadState("networkidle")

  // A name that belongs to another ingredient is refused, with the way out.
  await page.getByLabel("Ajouter un nom").fill(yellow)
  await expect(page.getByLabel("Doublon", { exact: true })).toBeDisabled()
  await save(page)
  await expect(page.getByText(/appartient déjà à/)).toBeVisible()
  await page.getByLabel("Ajouter un nom").fill("")

  await page.getByLabel("Doublon", { exact: true }).selectOption(yellow)
  await page.getByRole("button", { name: "Fusionner" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText(yellow)
  await dialog.getByRole("button", { name: "Fusionner" }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole("button", { name: `Retirer ${yellow}` })
  ).toBeVisible()
  const recipes = page.getByRole("region", { name: "Utilisé dans" })
  await expect(recipes.getByRole("listitem")).toHaveText([
    `Soupe ${tag}`,
    `Tarte ${tag}`,
  ])
  expect(await overflow(page)).toBeLessThanOrEqual(0)

  await page.getByLabel("Une pièce pèse (g)").fill("92,5")
  await save(page)
  await expect(heading(page)).toHaveText("Ingrédients et rayons")
  await page.getByRole("link", { name: onion }).click()
  await expect(page.getByLabel("Une pièce pèse (g)")).toHaveValue("92,5")

  // The recipe keeps its own words.
  await page.getByRole("link", { name: `Tarte ${tag}` }).click()
  await expect(heading(page)).toHaveText(`Tarte ${tag}`)
  await expect(page.getByText(yellow)).toBeVisible()
  expect(errors).toEqual([])
})

test("adds and deletes an ingredient by hand", async ({ page }) => {
  await open(page, "/ingredients/new")
  await page.getByLabel("Nom", { exact: true }).fill("Levure maison")
  await page.getByLabel("Rayon").selectOption("sweet")
  await save(page)
  await expect(heading(page)).toHaveText("Ingrédients et rayons")
  await page.getByRole("link", { name: "Levure maison" }).click()
  await page.getByRole("button", { name: "Supprimer l’ingrédient" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer" })
    .click()
  await expect(heading(page)).toHaveText("Ingrédients et rayons")
  await expect(page.getByRole("link", { name: "Levure maison" })).toHaveCount(0)
})

test("says when an aisle could not be saved", async ({ page }, testInfo) => {
  const name = `Panais ${testInfo.project.name}`
  await createRecipe(page, "Purée", [name])
  await open(page, "/ingredients")
  await page.route("**/_serverFn/**", (route) => route.abort())
  await page.getByLabel(`Rayon de ${name}`).selectOption("produce")
  await expect(page.getByText(/n’a pas été enregistré/)).toBeVisible()
  await page.unroute("**/_serverFn/**")
  await page.getByLabel(`Rayon de ${name}`).selectOption("produce")
  await expect(page.getByLabel(`Rayon de ${name}`)).toHaveCount(0)
})

test("shows hostile and endless names as text", async ({ page }, testInfo) => {
  const name = `<b>${testInfo.project.name}${"W".repeat(180)}`
  await createRecipe(page, "Nom sans fin", [name])
  await open(page, "/ingredients")
  await expect(page.getByRole("link", { name })).toBeVisible()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await page.getByRole("link", { name }).click()
  await expect(heading(page)).toHaveText(name)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test("requires an account to read or change the catalog", async ({
  page,
  browser,
}) => {
  await open(page, "/ingredients/new")
  const sent = page.waitForRequest(
    (r) => r.url().includes("/_serverFn/") && r.method() === "POST"
  )
  await page.getByLabel("Nom", { exact: true }).fill("Secret")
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
    const view = await stranger.request.get("/ingredients", { maxRedirects: 0 })
    expect(view.status()).toBe(307)
  } finally {
    await stranger.close()
  }
})

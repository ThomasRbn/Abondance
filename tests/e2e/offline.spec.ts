import { expect, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

// The other tests do without it: it would hide requests from them.
test.use({ serviceWorkers: "allow" })

test("opens and checks off the list without a network", async ({
  page,
  context,
  browser,
}, testInfo) => {
  const [leek, oil] = ["Poireau", "Huile"].map(
    (name) => `${name} béryl ${testInfo.project.name}`
  ) as [string, string]
  const box = (name: string) =>
    page.getByRole("checkbox", { name: `Pris : ${name}` })
  const offline = () => page.getByText("Abondance est injoignable")

  await signInAsDefault(page)
  await page.goto("/shopping")
  await page.waitForLoadState("networkidle")
  const form = page.getByRole("form", { name: "Ajouter un article" })
  for (const name of [leek, oil]) {
    await form.getByLabel("Ajouter un article").fill(name)
    await form.getByLabel("Ajouter un article").press("Enter")
    await expect(box(name)).toBeVisible()
  }
  // The page itself was saved before these two were added.
  await expect
    .poll(() =>
      page.evaluate(async () => Boolean(await caches.match("/shopping")))
    )
    .toBe(true)

  await context.setOffline(true)
  await box(leek).check()
  await expect(offline()).toBeVisible()

  // The phone closed the app: it opens again, from the home screen.
  await page.close()
  page = await context.newPage()
  await page.goto("/")
  await expect(page).toHaveURL(/\/shopping$/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Courses")
  await expect(box(leek)).toBeChecked()
  await expect(box(oil)).not.toBeChecked()
  await expect(offline()).toBeVisible()
  await box(oil).check()
  // With its own font.
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].some(({ status }) => status === "loaded")
    })
  ).toBe(true)
  // The other sections have nothing to show: the list stays.
  await page.getByRole("link", { name: "Semaine", exact: true }).click()
  await expect(page).toHaveURL(/\/shopping$/)
  await expect(box(oil)).toBeChecked()

  await context.setOffline(false)
  await expect(offline()).toHaveCount(0)
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await signInAsDefault(otherPage)
  await otherPage.goto("/shopping")
  for (const name of [leek, oil]) {
    await expect(
      otherPage.getByRole("checkbox", { name: `Pris : ${name}` })
    ).toBeChecked()
  }
  await other.close()

  // For the other tests.
  await page.reload()
  await page.waitForLoadState("networkidle")
  for (const name of [leek, oil]) {
    await page.locator("summary", { hasText: name }).click()
    await page.getByRole("button", { name: `Retirer : ${name}` }).click()
    await expect(box(name)).toHaveCount(0)
  }

  // Nothing is left for whoever uses the device next.
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.getByRole("button", { name: "Se déconnecter" }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBe(0)
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("shopping.list"))
    )
  ).toEqual([])
})

test("can be installed", async ({ page, request }) => {
  await page.goto("/")
  const href = await page.locator('link[rel="manifest"]').getAttribute("href")
  const manifest = await (await request.get(href ?? "")).json()
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/" })
  const icons = [
    ...manifest.icons.map((icon: { src: string }) => icon.src),
    await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"),
  ]
  expect(icons).toHaveLength(5)
  for (const icon of icons) {
    const response = await request.get(icon)
    expect(response.headers()["content-type"]).toMatch(/^image\//)
  }
})

import { type APIResponse, expect, type Page, test } from "@playwright/test"
import { signInAsDefault } from "./auth-helper"

/** Fails the test on any console error or uncaught exception, such as a hydration mismatch. */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

async function openSettings(page: Page) {
  await page.goto("/settings")
  // Changes made before hydration would be lost.
  await page.waitForLoadState("networkidle")
}

const region = (page: Page) => page.getByLabel("Pays ou région")
const currency = (page: Page) => page.getByLabel("Devise")
const preview = (page: Page) => page.getByText(/2026 ·/)
const status = (page: Page) =>
  page
    .locator("fieldset", { has: region(page) })
    .locator("[aria-live]")
    .first()

/** Signs in and puts the household back to France, euros, and French. */
async function reset(page: Page) {
  await signInAsDefault(page)
  await openSettings(page)
  if ((await page.locator("html").getAttribute("lang")) !== "fr") {
    await page.getByLabel(/Langue|Language/).selectOption("fr")
    await expect(page.locator("html")).toHaveAttribute("lang", "fr")
    await page.waitForLoadState("networkidle")
  }
  if ((await region(page).inputValue()) !== "FR") {
    await region(page).selectOption("FR")
    await expect(status(page)).toHaveText("Enregistré")
  }
  if ((await currency(page).inputValue()) !== "EUR") {
    await currency(page).selectOption("EUR")
    await expect(status(page)).toHaveText("Enregistré")
  }
}

test.beforeEach(async ({ page, context }) => {
  await context.clearCookies()
  await reset(page)
})

test.describe("pages", () => {
  for (const language of ["fr", "en"]) {
    test(`load without errors in ${language}`, async ({ page, context }) => {
      await context.addCookies([
        {
          name: "PARAGLIDE_LOCALE",
          value: language,
          url: "http://127.0.0.1",
        },
      ])
      const errors = watchErrors(page)
      for (const path of ["/", "/settings", "/no-such-page"]) {
        await page.goto(path)
        await page.waitForLoadState("networkidle")
        await expect(page.locator("html")).toHaveAttribute("lang", language)
      }
      // The browser reports the missing page's own 404, and nothing else.
      expect(errors).toEqual([
        "Failed to load resource: the server responded with a status of 404 ()",
      ])
    })
  }

  test("fits a phone screen without sideways scrolling", async ({ page }) => {
    await openSettings(page)
    // Same margin on both sides.
    const box = await region(page).boundingBox()
    const main = await page.locator("main").boundingBox()
    if (!box || !main) throw new Error("not visible")
    expect(box.x + box.width).toBeLessThanOrEqual(main.x + main.width - 20)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test("goes back home from the settings", async ({ page }) => {
    await openSettings(page)
    await page.getByRole("link", { name: "Recettes" }).click()
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe("regional settings", () => {
  test("saves the region and updates the preview", async ({ page }) => {
    const errors = watchErrors(page)
    await openSettings(page)
    await expect(preview(page)).toContainText("24 décembre 2026")
    await expect(preview(page)).toContainText("1 234,50 €")

    await region(page).selectOption("CH")
    await expect(status(page)).toHaveText("Enregistré")
    await expect(preview(page)).toContainText("1'234.50 €")

    await page.reload()
    await expect(region(page)).toHaveValue("CH")
    expect(errors).toEqual([])
  })

  test("saves the currency and updates the preview", async ({ page }) => {
    await openSettings(page)
    await currency(page).selectOption("JPY")
    await expect(status(page)).toHaveText("Enregistré")
    await expect(preview(page)).toContainText("1 235 JPY")
    await page.reload()
    await expect(currency(page)).toHaveValue("JPY")
  })

  test("keeps the last of several quick changes", async ({ page }) => {
    await openSettings(page)
    for (const code of ["BE", "CH", "US", "DE", "JP"]) {
      await region(page).selectOption(code)
    }
    await expect(status(page)).toHaveText("Enregistré")
    await expect(region(page)).toHaveValue("JP")
    await page.reload()
    await expect(region(page)).toHaveValue("JP")
  })

  test("can be used with the keyboard only", async ({ page, isMobile }) => {
    test.skip(isMobile, "No keyboard on a phone")
    await openSettings(page)
    await region(page).focus()
    await page.keyboard.type("Belgique")
    await expect(status(page)).toHaveText("Enregistré")
    await page.reload()
    await expect(region(page)).toHaveValue("BE")
  })

  test("says so and goes back when a save fails", async ({ page }) => {
    await openSettings(page)
    await page.route("**/_serverFn/**", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue()
    )
    await region(page).selectOption("US")
    await expect(status(page)).toContainText("Impossible d’enregistrer")
    await expect(region(page)).toHaveValue("FR")
    await expect(preview(page)).toContainText("1 234,50 €")

    await page.unroute("**/_serverFn/**")
    await region(page).selectOption("BE")
    await expect(status(page)).toHaveText("Enregistré")
  })

  test("handles a server error like a network error", async ({ page }) => {
    await openSettings(page)
    await page.route("**/_serverFn/**", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 500, body: "Internal Server Error" })
        : route.continue()
    )
    await currency(page).selectOption("USD")
    await expect(status(page)).toContainText("Impossible")
    await expect(currency(page)).toHaveValue("EUR")
  })

  test("recovers after going offline", async ({ page, context }) => {
    await openSettings(page)
    await context.setOffline(true)
    await region(page).selectOption("US")
    await expect(status(page)).toContainText("Impossible")
    await expect(region(page)).toHaveValue("FR")
    await context.setOffline(false)
    await region(page).selectOption("US")
    await expect(status(page)).toHaveText("Enregistré")
  })

  test("shows a slow save as in progress", async ({ page }) => {
    await openSettings(page)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() === "POST") await held
      await route.continue()
    })
    await region(page).selectOption("LU")
    await expect(status(page)).toHaveText("Enregistrement…")
    release()
    await expect(status(page)).toHaveText("Enregistré")
  })

  test("is shared by everyone in the household", async ({ page, browser }) => {
    await openSettings(page)
    await region(page).selectOption("CA")
    await expect(status(page)).toHaveText("Enregistré")

    const other = await browser.newContext({ locale: "en-US" })
    const otherPage = await other.newPage()
    await signInAsDefault(otherPage)
    await otherPage.goto("/settings")
    await expect(
      otherPage.getByLabel(/Pays ou région|Country or region/)
    ).toHaveValue("CA")
    await other.close()
  })

  test("refuses tampered requests and keeps the settings", async ({ page }) => {
    await openSettings(page)
    const request = page.waitForRequest(
      (r) => r.url().includes("/_serverFn/") && r.method() === "POST"
    )
    await region(page).selectOption("BE")
    const sent = await request
    await expect(status(page)).toHaveText("Enregistré")

    // Server functions answer 200 with the error in the body.
    const refused = async (response: APIResponse) =>
      !response.ok() || (await response.text()).includes("$TSR/Error")

    const body = sent.postData() ?? ""
    expect(body).toContain("BE")
    for (const [from, to] of [
      ["BE", "XX"],
      ["BE", "be"],
      ["BE", "Belgique"],
      ["EUR", "eur"],
      ["EUR", "EURO"],
      ['"BE"', "null"],
      ['"BE"', "42"],
      ['"BE"', `"${"A".repeat(100_000)}"`],
    ]) {
      const response = await page.request.post(sent.url(), {
        headers: sent.headers(),
        data: body.replaceAll(from, to),
      })
      expect(await refused(response), `${from} → ${to.slice(0, 20)}`).toBe(true)
    }
    for (const data of ["", "not json", "{}", "[]", '{"data":{}}']) {
      const response = await page.request.post(sent.url(), {
        headers: sent.headers(),
        data,
      })
      expect(await refused(response), data).toBe(true)
    }

    await page.reload()
    await expect(region(page)).toHaveValue("BE")
    await expect(currency(page)).toHaveValue("EUR")
  })

  test("shows the running version under About", async ({ page }) => {
    await openSettings(page)
    const about = page.getByRole("region", { name: "À propos" })
    await expect(about).toBeVisible()
    const health = await (await page.request.get("/api/health")).json()
    await expect(about).toContainText(health.version)
    if (health.commit) {
      await expect(about).toContainText(health.commit.slice(0, 7))
    }
  })
})

test.describe("language", () => {
  test("follows the browser's language on the sign-in screen before signing in", async ({
    browser,
  }) => {
    const context = await browser.newContext({ locale: "en-GB" })
    const page = await context.newPage()
    await page.goto("/sign-in")
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    await expect(page.getByLabel("Language")).toHaveValue("en")
    await context.close()
  })

  test("switches language and remembers it", async ({ page, context }) => {
    const errors = watchErrors(page)
    await openSettings(page)
    await page.getByLabel("Langue").selectOption("en")
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings")
    const cookies = await context.cookies()
    expect(cookies.find((c) => c.name === "PARAGLIDE_LOCALE")?.value).toBe("en")

    await page.reload()
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    // Dates follow the household's region, in the person's language.
    await expect(preview(page)).toContainText("December")

    await page.getByLabel("Language").selectOption("fr")
    await expect(page.locator("html")).toHaveAttribute("lang", "fr")
    expect(errors).toEqual([])
  })

  test("keeps the household settings when switching language", async ({
    page,
  }) => {
    await openSettings(page)
    await region(page).selectOption("CH")
    await expect(status(page)).toHaveText("Enregistré")
    await page.getByLabel("Langue").selectOption("en")
    await expect(page.getByLabel("Country or region")).toHaveValue("CH")
    await page.getByLabel("Language").selectOption("fr")
    await expect(page.locator("html")).toHaveAttribute("lang", "fr")
  })
})

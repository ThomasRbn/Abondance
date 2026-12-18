import { expect, type Page, test } from "@playwright/test"
import {
  DEFAULT_PASSWORD,
  DEFAULT_USERNAME,
  signIn,
  signInAsDefault,
} from "./auth-helper"

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

test.describe("authentication", () => {
  test("creates the first account on a fresh install and closes /setup afterwards", async ({
    page,
    context,
  }) => {
    const errors = watchErrors(page)
    await context.clearCookies()
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")

    const pathname = new URL(page.url()).pathname
    if (pathname === "/setup") {
      // Inline validation checks before submitting a valid account.
      await page.getByLabel("Identifiant").fill("a")
      await page.getByLabel(/^Mot de passe$/).fill("short")
      await page.getByLabel("Confirmer le mot de passe").fill("other")
      await page.getByRole("button", { name: "Créer le compte" }).click()
      await expect(page.getByText(/entre 2 et 30/)).toBeVisible()

      await page.getByLabel("Identifiant").fill(DEFAULT_USERNAME)
      await page.getByLabel(/^Mot de passe$/).fill(DEFAULT_PASSWORD)
      await page.getByLabel("Confirmer le mot de passe").fill("different-pass")
      await page.getByRole("button", { name: "Créer le compte" }).click()
      await expect(page.getByText(/ne correspondent pas/)).toBeVisible()

      await page.getByLabel("Confirmer le mot de passe").fill(DEFAULT_PASSWORD)
      await page.getByRole("button", { name: "Créer le compte" }).click()
      await expect(page).toHaveURL(/\/$/)
      await page.waitForLoadState("networkidle")
    } else {
      await signInAsDefault(page)
    }

    // /setup must redirect away once an account exists.
    await page.goto("/setup")
    await expect(page).toHaveURL(/\/$/)
    expect(errors).toEqual([])
  })

  test("blocks unauthenticated visitors and direct server function calls with 401", async ({
    page,
    context,
    browser,
  }) => {
    await signInAsDefault(page)
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    if ((await page.locator("html").getAttribute("lang")) !== "fr") {
      await page.getByLabel(/Langue|Language/).selectOption("fr")
      await expect(page.locator("html")).toHaveAttribute("lang", "fr")
      await page.waitForLoadState("networkidle")
    }

    // Capture a real settings mutation URL while authenticated.
    const captured = page.waitForRequest(
      (r) => r.url().includes("/_serverFn/") && r.method() === "POST"
    )
    await page.getByLabel("Pays ou région").selectOption("BE")
    const req = await captured
    await expect(
      page.locator("fieldset", { has: page.getByLabel("Pays ou région") })
    ).toContainText("Enregistré")

    // An unauthenticated context cannot read pages or call the server function.
    const visitor = await browser.newContext({ locale: "fr-FR" })
    const visitorPage = await visitor.newPage()
    for (const path of ["/", "/settings", "/setup"]) {
      await visitorPage.goto(path)
      await expect(visitorPage).toHaveURL(/\/sign-in$/)
      await expect(visitorPage.locator("body")).not.toContainText(
        "Pays ou région"
      )
    }

    const headers = { ...req.headers() }
    delete headers.cookie
    const unauthedResponse = await visitor.request.post(req.url(), {
      headers,
      data: (req.postData() ?? "").replaceAll("BE", "US"),
    })
    expect(unauthedResponse.status()).toBe(401)
    await visitor.close()

    // Household settings were not altered by the unauthenticated call.
    await page.reload()
    await expect(page.getByLabel("Pays ou région")).toHaveValue("BE")

    // Restore FR and clear cookies cleanly.
    await page.getByLabel("Pays ou région").selectOption("FR")
    await expect(
      page.locator("fieldset", { has: page.getByLabel("Pays ou région") })
    ).toContainText("Enregistré")
    await context.clearCookies()
  })

  test("supports multiple household accounts with shared data and per-account language applied on sign-in", async ({
    page,
    context,
  }) => {
    const errors = watchErrors(page)
    await context.clearCookies()
    await signInAsDefault(page)
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    if ((await page.locator("html").getAttribute("lang")) !== "fr") {
      await page.getByLabel(/Langue|Language/).selectOption("fr")
      await expect(page.locator("html")).toHaveAttribute("lang", "fr")
      await page.waitForLoadState("networkidle")
    }

    // Ensure thomas is saved in French.
    if ((await page.locator("html").getAttribute("lang")) !== "fr") {
      await page.getByLabel(/Langue|Language/).selectOption("fr")
      await expect(page.locator("html")).toHaveAttribute("lang", "fr")
      await page.waitForLoadState("networkidle")
    }

    // Add a second household member.
    const addForm = page.locator("form", {
      has: page.getByRole("heading", { name: "Ajouter une personne" }),
    })
    await addForm.getByLabel("Identifiant").fill("marie")
    await addForm.getByLabel(/^Mot de passe$/).fill("marie-pass-123")
    await addForm.getByLabel("Confirmer le mot de passe").fill("marie-pass-123")
    await addForm.getByRole("button", { name: "Ajouter le compte" }).click()
    await expect(addForm).toContainText("Compte marie créé.")

    // Caller remains signed in as thomas.
    await expect(page.getByText("Connecté en tant que thomas")).toBeVisible()

    // Duplicate username is rejected.
    await addForm.getByLabel("Identifiant").fill("MARIE")
    await addForm.getByLabel(/^Mot de passe$/).fill("marie-pass-999")
    await addForm.getByLabel("Confirmer le mot de passe").fill("marie-pass-999")
    await addForm.getByRole("button", { name: "Ajouter le compte" }).click()
    await expect(addForm).toContainText("Cet identifiant est déjà utilisé.")

    // Change household region as thomas.
    await page.getByLabel("Pays ou région").selectOption("CH")
    await expect(
      page.locator("fieldset", { has: page.getByLabel("Pays ou région") })
    ).toContainText("Enregistré")

    // Sign out as thomas.
    await page.getByRole("button", { name: "Se déconnecter" }).click()
    await expect(page).toHaveURL(/\/sign-in$/)

    // Wrong password shows generic error.
    await page.getByLabel("Identifiant").fill("marie")
    await page.getByLabel("Mot de passe").fill("wrong-password")
    await page.getByRole("button", { name: "Se connecter" }).click()
    await expect(
      page.getByText("Identifiant ou mot de passe incorrect.")
    ).toBeVisible()

    // Sign in as marie, see shared household region CH, and save English on marie's account.
    await signIn(page, "marie", "marie-pass-123")
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    await expect(page.getByText("Connecté en tant que marie")).toBeVisible()
    await expect(page.getByLabel("Pays ou région")).toHaveValue("CH")

    await page.getByLabel("Langue").selectOption("en")
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    await expect(page.getByText("Signed in as marie")).toBeVisible()

    // Sign out -> browser cookie is currently "en". Sign in as thomas -> automatically switches to "fr"!
    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.locator("html")).toHaveAttribute("lang", "en")

    await signIn(page, DEFAULT_USERNAME, DEFAULT_PASSWORD)
    await expect(page.locator("html")).toHaveAttribute("lang", "fr")

    // Sign out -> cookie is now "fr". Sign in as marie -> automatically switches back to "en"!
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    await page.getByRole("button", { name: "Se déconnecter" }).click()
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.locator("html")).toHaveAttribute("lang", "fr")

    await signIn(page, "marie", "marie-pass-123")
    await expect(page.locator("html")).toHaveAttribute("lang", "en")

    // Change marie's password and verify old password fails while new password works.
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    const passwordForm = page.locator("form", {
      has: page.getByRole("heading", { name: "Password" }),
    })
    await passwordForm.getByLabel("Current password").fill("wrong-current")
    await passwordForm.getByLabel("New password").fill("marie-new-pass-456")
    await passwordForm.getByLabel("Confirm password").fill("marie-new-pass-456")
    await passwordForm.getByRole("button", { name: "Change password" }).click()
    await expect(passwordForm).toContainText(
      "Your current password is incorrect."
    )

    await passwordForm.getByLabel("Current password").fill("marie-pass-123")
    await passwordForm.getByRole("button", { name: "Change password" }).click()
    await expect(passwordForm).toContainText("Password updated.")

    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page).toHaveURL(/\/sign-in$/)

    // Old password rejected.
    await page.getByLabel("Username").fill("marie")
    await page.getByLabel("Password").fill("marie-pass-123")
    await page.getByRole("button", { name: "Sign in" }).click()
    await expect(
      page.getByText("Incorrect username or password.")
    ).toBeVisible()

    // New password accepted.
    await signIn(page, "marie", "marie-new-pass-456")
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")
    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page).toHaveURL(/\/sign-in$/)

    // Sign back in as thomas, reset region to FR, and delete marie with explicit confirmation.
    await signIn(page, DEFAULT_USERNAME, DEFAULT_PASSWORD)
    await page.goto("/settings")
    await page.waitForLoadState("networkidle")

    await page.getByLabel("Pays ou région").selectOption("FR")
    await expect(
      page.locator("fieldset", { has: page.getByLabel("Pays ou région") })
    ).toContainText("Enregistré")

    await page.getByRole("button", { name: "Supprimer marie" }).click()
    await page.getByRole("button", { name: "Confirmer" }).click()
    await expect(
      page.getByRole("button", { name: "Supprimer marie" })
    ).toHaveCount(0)

    // The last remaining account cannot be deleted.
    await expect(
      page.getByRole("button", { name: "Supprimer thomas" })
    ).toBeDisabled()
    await expect(
      page.getByText("Au moins un compte doit rester actif.")
    ).toBeVisible()

    expect(errors).toEqual([])
  })
})

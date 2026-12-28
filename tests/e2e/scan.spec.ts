import { writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import { eanBars } from "../../src/test/ean.ts"
import { signInAsDefault } from "./auth-helper"

// What serve.ts knows as "Semoule fine", 500 g.
const known = "3000000000014"

/**
 * A film that Chromium plays again and again in place of the camera: the bars
 * for 2 seconds, then nothing for 2 seconds.
 */
function film(code: string): string {
  const [width, height] = [640, 480]
  const bars = eanBars(code)
  const luma = (isShown: boolean) => {
    const image = Buffer.alloc((width * height * 3) / 2, 235)
    // No color.
    image.fill(128, width * height)
    if (!isShown) return image
    for (let y = 120; y < 360; y++) {
      for (let x = 0; x < bars.length * 5; x++) {
        if (bars[Math.floor(x / 5)] === "1") image[y * width + 80 + x] = 16
      }
    }
    return image
  }
  const frames = Array.from({ length: 20 }, (_, i) => [
    Buffer.from("FRAME\n"),
    luma(i < 10),
  ]).flat()
  const path = join(tmpdir(), "abondance-e2e-camera.y4m")
  const header = Buffer.from(
    `YUV4MPEG2 W${width} H${height} F5:1 Ip A1:1 C420\n`
  )
  writeFileSync(path, Buffer.concat([header, ...frames]))
  return path
}

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${film(known)}`,
    ],
  },
})

test("puts away what passes in front of the camera", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const elsewhere: string[] = []
  page.on("request", (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) {
      elsewhere.push(request.url())
    }
  })
  await signInAsDefault(page)
  await page.goto("/pantry")
  await page.waitForLoadState("networkidle")
  await page.getByRole("link", { name: "Scanner des codes-barres" }).click()
  const undo = page.getByRole("button", { name: "Annuler : Semoule fine" })
  // One pass counts once, the next one adds another.
  await expect(undo).toHaveCount(1, { timeout: 15_000 })
  await page.waitForTimeout(1000)
  await expect(undo).toHaveCount(1)
  await expect(undo).toHaveCount(2, { timeout: 10_000 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.getByRole("link", { name: "Réserve", exact: true }).first().click()
  const row = page.getByRole("listitem").filter({ hasText: "Semoule fine" })
  await expect(row.first()).toContainText(/500\sg/)
  // Leaves nothing for the next test.
  const finish = page.getByRole("button", { name: "Fini : Semoule fine" })
  for (let left = await finish.count(); left > 0; left--) {
    await finish.first().click()
    await expect(finish).toHaveCount(left - 1)
  }
  expect(elsewhere).toEqual([])
  expect(errors).toEqual([])
})

test("links an unknown code once, and undoes the last scan", async ({
  page,
}, testInfo) => {
  const suffix = testInfo.project.name
  const code = suffix === "phone" ? "3000000000021" : "3000000000038"
  const name = `Fonio ${suffix}`
  await signInAsDefault(page)
  // Without a camera, codes can be typed.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined })
  })
  await page.goto("/pantry/scan")
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("alert").first()).toContainText("Tapez le code")
  const field = page.getByLabel("Code sous les barres")
  await field.fill(code)
  await field.press("Enter")
  const form = page.getByRole("form", { name: `Ranger : ${code}` })
  await expect(page.getByText(/^Produit inconnu/)).toBeVisible()
  await form.getByLabel("Produit").fill(name)
  await form.getByLabel("Quantité", { exact: true }).fill("400")
  await form.getByLabel("Unité", { exact: true }).selectOption("g")
  await form.getByRole("button", { name: "Ranger" }).click()
  const undo = page.getByRole("button", { name: `Annuler : ${name}` })
  await expect(undo).toHaveCount(1)
  await field.fill(code)
  await field.press("Enter")
  await expect(undo).toHaveCount(2)
  await undo.first().click()
  await expect(undo).toHaveCount(1)
  await undo.click()
  await expect(undo).toHaveCount(0)
  await page.goto("/pantry")
  await expect(page.getByText(name)).toHaveCount(0)
})

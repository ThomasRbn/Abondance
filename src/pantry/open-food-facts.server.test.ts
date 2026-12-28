import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { findProduct } from "./open-food-facts.server"

const code = "3017620422003"
const answer = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => Response.json(body, { status }))
const found = (product: object) =>
  answer({ result: { id: "product_found" }, product })

// Each test has its own minute.
let minute = 0
beforeEach(() => {
  vi.useFakeTimers({ now: ++minute * 120_000, toFake: ["Date"] })
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x")
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it("reads the name, the size and what it may be", async () => {
  const fetch = found({
    product_name: "Choco spread",
    product_name_fr: "  Pâte   choco ",
    generic_name_fr: "Pâte à tartiner",
    categories_tags_fr: ["Petit-déjeuners", "Pâtes à tartiner", "en:Spreads"],
    brands: "Marque",
    quantity: "2 x 200 g e",
  })
  expect(await findProduct(code, "fr", fetch)).toEqual({
    status: "found",
    product: {
      name: "Pâte choco",
      brand: "Marque",
      amount: { quantity: 400, unit: "g" },
      kinds: ["Pâte choco", "Pâte à tartiner", "Pâtes à tartiner"],
    },
  })
  const [url, init] = fetch.mock.calls[0] ?? []
  expect(String(url)).toMatch(
    /^https:\/\/world\.openfoodfacts\.org\/api\/v3\/product\/3017620422003\?lc=fr&fields=/
  )
  expect(new Headers(init?.headers).get("User-Agent")).toMatch(/^Abondance\//)
})

it("does without what is missing or odd", async () => {
  const fetch = found({
    product_name: "x".repeat(1000),
    brands: null,
    quantity: 12,
    categories_tags_en: "no",
  })
  const result = await findProduct(code, "en", fetch)
  if (result.status !== "found") throw new Error(result.status)
  expect(result.product).toMatchObject({ brand: null, amount: null })
  expect(result.product.name.length).toBeLessThan(1000)
  // A page without a name identifies nothing.
  expect(await findProduct(code, "en", found({ brands: "A" }))).toEqual({
    status: "not_found",
  })
})

it("tells an unknown product from a service that is down", async () => {
  const missing = { result: { id: "product_not_found" } }
  expect(await findProduct(code, "fr", answer(missing, 404))).toEqual({
    status: "not_found",
  })
  for (const fetch of [
    answer(missing, 503),
    answer({}, 429),
    answer("nope", 404),
    vi.fn<typeof globalThis.fetch>(async () => new Response("<html>")),
    vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("fetch failed")
    }),
  ]) {
    expect(await findProduct(code, "fr", fetch)).toEqual({
      status: "unavailable",
    })
  }
})

it("asks no more often than allowed", async () => {
  const fetch = found({ product_name: "Riz" })
  for (let i = 0; i < 15; i++) await findProduct(code, "fr", fetch)
  expect(await findProduct(code, "fr", fetch)).toEqual({
    status: "unavailable",
  })
  expect(fetch).toHaveBeenCalledTimes(15)
  vi.setSystemTime(Date.now() + 60_000)
  expect((await findProduct(code, "fr", fetch)).status).toBe("found")
})

it("can ask a mirror", async () => {
  vi.stubEnv("OPEN_FOOD_FACTS_URL", "http://mirror.test:8080")
  const fetch = found({ product_name: "Riz" })
  await findProduct(code, "fr", fetch)
  expect(String(fetch.mock.calls[0]?.[0])).toMatch(
    /^http:\/\/mirror\.test:8080\/api\/v3\/product\//
  )
})

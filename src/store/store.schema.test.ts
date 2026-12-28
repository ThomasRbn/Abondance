import { expect, it } from "vitest"
import { type StoreSettings, storeSettingsSchema } from "./store.schema"

const valid: StoreSettings = {
  store: { retailer: "Example Drive", url: "https://drive.example.com/town" },
  priorities: ["price", "brand", "organic"],
  tolerance: 20,
  allowLarger: true,
}
const urlOf = (url: string) => {
  const result = storeSettingsSchema.safeParse({
    ...valid,
    store: { retailer: "Example Drive", url },
  })
  return result.success ? result.data.store?.url : null
}

it("completes and tidies the address", () => {
  expect(urlOf(" drive.example.com ")).toBe("https://drive.example.com/")
  expect(urlOf("HTTPS://Drive.Example.com/a?b=c#/d")).toBe(
    "https://drive.example.com/a?b=c#/d"
  )
  expect(urlOf("http://drive.example.com:8080/a")).toBe(
    "http://drive.example.com:8080/a"
  )
})

it("refuses what is not the address of a website", () => {
  for (const url of [
    "",
    "  ",
    "Example Drive",
    "example",
    "ftp://example.com",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://",
    "https://me@example.com",
    "https://me:secret@example.com",
    `https://example.com/${"a".repeat(2000)}`,
  ]) {
    expect(urlOf(url), url).toBeNull()
  }
})

it("accepts no store, but not half of one", () => {
  const accepts = (store: unknown) =>
    storeSettingsSchema.safeParse({ ...valid, store }).success
  expect(accepts(null)).toBe(true)
  expect(accepts({ retailer: " ", url: "example.com" })).toBe(false)
  expect(accepts({ retailer: "a\nb", url: "example.com" })).toBe(false)
  expect(accepts({ retailer: "a".repeat(101), url: "example.com" })).toBe(false)
  expect(accepts({ url: "example.com" })).toBe(false)
})

it("wants each priority once and a known tolerance", () => {
  const accepts = (change: object) =>
    storeSettingsSchema.safeParse({ ...valid, ...change }).success
  expect(accepts({ priorities: ["organic", "price", "brand"] })).toBe(true)
  expect(accepts({ priorities: ["price", "price", "brand"] })).toBe(false)
  expect(accepts({ priorities: ["price", "brand"] })).toBe(false)
  expect(accepts({ priorities: ["price", "brand", "color"] })).toBe(false)
  for (const tolerance of [-10, 5, 60, "20", null]) {
    expect(accepts({ tolerance }), String(tolerance)).toBe(false)
  }
})

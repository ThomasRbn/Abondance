import { describe, expect, it } from "vitest"
import {
  createFormatter,
  currencyCodes,
  currencyOptions,
  regionalSettingsSchema,
  regionCodes,
  regionOptions,
} from "./regional"

// Intl output uses narrow and regular no-break spaces: compare on plain ones.
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ")
const christmas = new Date(2026, 11, 25)

describe("createFormatter", () => {
  it("formats for France in French", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    expect(format.date(christmas, "short")).toBe("25/12/2026")
    expect(plain(format.currency(1234.5))).toBe("1 234,50 €")
  })

  it("keeps the region's date order in another language", () => {
    const format = createFormatter("en", { region: "FR", currency: "EUR" })
    expect(format.date(christmas, "short")).toBe("25/12/2026")
    expect(format.date(christmas)).toBe("25 Dec 2026")
  })

  it("formats for the United States", () => {
    const format = createFormatter("en", { region: "US", currency: "USD" })
    expect(format.date(christmas, "short")).toBe("12/25/26")
    expect(format.currency(1234.5)).toBe("$1,234.50")
  })

  it("falls back to the language's conventions for unknown pairs", () => {
    const format = createFormatter("fr", { region: "US", currency: "USD" })
    expect(format.date(christmas, "short")).toBe("25/12/2026")
  })
})

describe("regionalSettingsSchema", () => {
  it("accepts known codes", () => {
    expect(
      regionalSettingsSchema.safeParse({ region: "BE", currency: "EUR" })
        .success
    ).toBe(true)
  })

  it("rejects unknown codes", () => {
    for (const value of [
      { region: "France", currency: "EUR" },
      { region: "FR", currency: "eur" },
      { region: "EU", currency: "EUR" },
      { region: "FR", currency: "XXX" },
    ]) {
      expect(regionalSettingsSchema.safeParse(value).success).toBe(false)
    }
  })
})

describe("options", () => {
  it("lists every region and currency once", () => {
    expect(new Set(regionCodes).size).toBe(regionCodes.length)
    expect(new Set(currencyCodes).size).toBe(currencyCodes.length)
    expect(regionCodes).toContain("FR")
    expect(currencyCodes).toContain("EUR")
  })

  it("names them in the interface language, sorted by name", () => {
    const regions = regionOptions("fr")
    expect(regions.find((r) => r.code === "DE")?.name).toBe("Allemagne")
    const names = regions.map((r) => r.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "fr")))
    expect(currencyOptions("fr").find((c) => c.code === "EUR")?.name).toBe(
      "Euro"
    )
    expect(currencyOptions("en").find((c) => c.code === "USD")?.name).toBe(
      "US Dollar"
    )
  })
})

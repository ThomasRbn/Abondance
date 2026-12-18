import { describe, expect, it } from "vitest"
import { locales } from "@/paraglide/runtime"
import {
  createFormatter,
  currencyCodes,
  currencyOptions,
  formatLocale,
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

  it("uses the currency's own number of decimals", () => {
    const yen = createFormatter("fr", { region: "FR", currency: "JPY" })
    expect(plain(yen.currency(1234.5))).toBe("1 235 JPY")
    const dinar = createFormatter("en", { region: "US", currency: "KWD" })
    expect(plain(dinar.currency(1.2345))).toBe("KWD 1.235")
  })

  it("never shows minus zero", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    expect(plain(format.currency(-0))).toBe("0,00 €")
    expect(plain(format.currency(-0.001))).toBe("0,00 €")
    expect(format.number(-0)).toBe("0")
    expect(format.number(-0.4, { maximumFractionDigits: 0 })).toBe("0")
  })

  it("keeps the sign of real negative amounts", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    expect(plain(format.currency(-12.5))).toBe("-12,50 €")
    expect(format.number(-3)).toBe("-3")
  })

  it("formats extreme amounts without failing", () => {
    const format = createFormatter("en", { region: "US", currency: "USD" })
    expect(format.currency(1e21)).toBe("$1,000,000,000,000,000,000,000.00")
    expect(format.currency(0.005)).toBe("$0.01")
    expect(format.currency(Number.POSITIVE_INFINITY)).toBe("$∞")
    expect(format.currency(Number.NaN)).toBe("$NaN")
  })

  it("lets number options override the defaults", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    expect(plain(format.number(0.25, { style: "percent" }))).toBe("25 %")
    expect(format.number(5, { signDisplay: "always" })).toBe("+5")
  })

  it("shows the local day of a moment late at night", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    const lastMinute = new Date(2026, 11, 31, 23, 59)
    expect(format.date(lastMinute, "short")).toBe("31/12/2026")
  })

  it("refuses an invalid date rather than showing nonsense", () => {
    const format = createFormatter("fr", { region: "FR", currency: "EUR" })
    expect(() => format.date(new Date("not a date"))).toThrow(RangeError)
  })

  it("builds a locale from the language and the region", () => {
    expect(formatLocale("en", "FR")).toBe("en-FR")
    expect(Intl.getCanonicalLocales(formatLocale("fr", "XK"))).toEqual([
      "fr-XK",
    ])
  })

  it("works for every language, region and currency", () => {
    for (const language of locales) {
      for (const region of regionCodes) {
        const format = createFormatter(language, { region, currency: "EUR" })
        expect(format.date(christmas, "short")).toMatch(/\d/)
      }
      for (const currency of currencyCodes) {
        const format = createFormatter(language, { region: "FR", currency })
        expect(format.currency(1)).toMatch(/1/)
      }
    }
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

  it("rejects malformed input", () => {
    for (const value of [
      {},
      { region: "FR" },
      { currency: "EUR" },
      { region: "fr", currency: "EUR" },
      { region: " FR", currency: "EUR" },
      { region: "FR ", currency: "EUR" },
      { region: "", currency: "" },
      { region: "FR", currency: "EURO" },
      { region: 33, currency: "EUR" },
      { region: null, currency: "EUR" },
      { region: ["FR"], currency: "EUR" },
      { region: "FR'; drop table settings; --", currency: "EUR" },
      null,
      "FR",
    ]) {
      expect(regionalSettingsSchema.safeParse(value).success).toBe(false)
    }
  })

  it("keeps only the known fields", () => {
    const result = regionalSettingsSchema.parse({
      region: "FR",
      currency: "EUR",
      defaultServings: 40,
      id: 2,
    })
    expect(result).toEqual({ region: "FR", currency: "EUR" })
  })

  it("accepts every listed code", () => {
    for (const region of regionCodes) {
      expect(
        regionalSettingsSchema.safeParse({ region, currency: "EUR" }).success
      ).toBe(true)
    }
    for (const currency of currencyCodes) {
      expect(
        regionalSettingsSchema.safeParse({ region: "FR", currency }).success
      ).toBe(true)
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

  it("only lists well-formed codes, in order", () => {
    for (const code of regionCodes) expect(code).toMatch(/^[A-Z]{2}$/)
    for (const code of currencyCodes) expect(code).toMatch(/^[A-Z]{3}$/)
    expect([...regionCodes].sort()).toEqual(regionCodes)
    expect([...currencyCodes].sort()).toEqual(currencyCodes)
  })

  it("only lists currencies the runtime can format", () => {
    const supported = Intl.supportedValuesOf("currency")
    expect(currencyCodes.filter((code) => !supported.includes(code))).toEqual(
      []
    )
  })

  it("leaves out codes that are not places or not money", () => {
    for (const code of ["EU", "UN", "ZZ", "QO", "AA"]) {
      expect(regionCodes).not.toContain(code)
    }
    for (const code of ["XXX", "XTS", "XAU", "XAG", "XDR", "EUR "]) {
      expect(currencyCodes).not.toContain(code)
    }
  })

  it("has a name for every region and currency in every language", () => {
    for (const language of locales) {
      for (const option of [
        ...regionOptions(language),
        ...currencyOptions(language),
      ]) {
        expect(option.name).not.toBe(option.code)
        expect(option.name.trim()).toBe(option.name)
      }
    }
  })

  it("starts currency names with a capital", () => {
    for (const language of locales) {
      for (const { name } of currencyOptions(language)) {
        expect(name[0]).toBe(name[0]?.toLocaleUpperCase(language))
      }
    }
  })

  it("does not change the shared code lists when sorting", () => {
    const before = [...regionCodes]
    regionOptions("fr")
    currencyOptions("en")
    expect(regionCodes).toEqual(before)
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

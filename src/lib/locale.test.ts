import { describe, expect, it } from "vitest"
import { m } from "@/paraglide/messages"
import { baseLocale, locales } from "@/paraglide/runtime"
import { isLocale, languageName } from "./locale"

describe("locales", () => {
  it("uses French as the base language", () => {
    expect(baseLocale).toBe("fr")
    expect(locales).toEqual(expect.arrayContaining(["fr", "en"]))
  })

  it("names each language in that language", () => {
    expect(languageName("fr")).toBe("Français")
    expect(languageName("en")).toBe("English")
  })

  it("names every supported language with a capital", () => {
    for (const locale of locales) {
      const name = languageName(locale)
      expect(name).not.toBe(locale)
      expect(name[0]).toBe(name[0]?.toLocaleUpperCase(locale))
    }
  })

  it("recognizes supported locales only", () => {
    expect(isLocale("fr")).toBe(true)
    expect(isLocale("de")).toBe(false)
  })

  it("is strict about the spelling of a locale", () => {
    for (const value of ["", "FR", "Fr", " fr", "fr ", "fr-FR", "fr_FR", "f"]) {
      expect(isLocale(value)).toBe(false)
    }
  })

  it("does not treat object properties as locales", () => {
    for (const value of ["constructor", "__proto__", "toString", "length"]) {
      expect(isLocale(value)).toBe(false)
    }
  })

  it("translates messages", () => {
    expect(m.language_label({}, { locale: "fr" })).toBe("Langue")
    expect(m.language_label({}, { locale: "en" })).toBe("Language")
  })

  it("fills in message parameters", () => {
    expect(
      m.settings_currency_option(
        { name: "Euro", code: "EUR" },
        { locale: "fr" }
      )
    ).toBe("Euro (EUR)")
    expect(
      m.settings_currency_option(
        { name: "<b>Euro</b>", code: "EUR" },
        { locale: "en" }
      )
    ).toBe("<b>Euro</b> (EUR)")
  })
})

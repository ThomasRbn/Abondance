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

  it("recognizes supported locales only", () => {
    expect(isLocale("fr")).toBe(true)
    expect(isLocale("de")).toBe(false)
  })

  it("translates messages", () => {
    expect(m.language_label({}, { locale: "fr" })).toBe("Langue")
    expect(m.language_label({}, { locale: "en" })).toBe("Language")
  })
})

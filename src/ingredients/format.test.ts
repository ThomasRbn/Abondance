import { describe, expect, it } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { aisles } from "./aisles"
import { aisleLabel, matches } from "./format"

describe("aisleLabel", () => {
  it.each(["fr", "en"] as const)("names every aisle once in %s", (locale) => {
    overwriteGetLocale(() => locale)
    expect(new Set(aisles.map(aisleLabel)).size).toBe(aisles.length)
  })
})

describe("matches", () => {
  const egg = { name: "Œuf", synonyms: ["Jaune d’œuf", "Blancs"] }

  it.each(["", "  ", "œuf", "OEUF", "d'oe", "blanc", " uf "])(
    "finds it with “%s”",
    (search) => {
      expect(matches(egg, search)).toBe(true)
    }
  )

  it("ignores accents both ways", () => {
    expect(matches({ name: "Crème", synonyms: [] }, "creme")).toBe(true)
    expect(matches({ name: "Creme", synonyms: [] }, "crème")).toBe(true)
  })

  it.each(["boeuf", "œuf blanc", ".*", "("])(
    "does not find it with “%s”",
    (s) => {
      expect(matches(egg, s)).toBe(false)
    }
  )
})

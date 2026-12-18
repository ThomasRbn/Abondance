import { describe, expect, it } from "vitest"
import { capitalize, cn } from "./utils"

describe("cn", () => {
  it("keeps the last conflicting Tailwind class", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4")
  })

  it("ignores falsy values", () => {
    expect(cn("flex", false, undefined, "gap-2")).toBe("flex gap-2")
  })

  it("gives an empty string when there is nothing", () => {
    expect(cn()).toBe("")
    expect(cn(null, false, "")).toBe("")
  })
})

describe("capitalize", () => {
  it("uppercases the first letter only", () => {
    expect(capitalize("euro", "fr")).toBe("Euro")
    expect(capitalize("dollar des États-Unis", "fr")).toBe(
      "Dollar des États-Unis"
    )
  })

  it("handles accented first letters", () => {
    expect(capitalize("élan", "fr")).toBe("Élan")
  })

  it("follows the language's rules", () => {
    expect(capitalize("istanbul", "tr")).toBe("İstanbul")
    expect(capitalize("istanbul", "en")).toBe("Istanbul")
  })

  it("leaves empty text, capitals and non-letters alone", () => {
    expect(capitalize("", "fr")).toBe("")
    expect(capitalize("Euro", "fr")).toBe("Euro")
    expect(capitalize("1 kg", "fr")).toBe("1 kg")
    expect(capitalize(" euro", "fr")).toBe(" euro")
  })

  it("does not split characters outside the basic plane", () => {
    expect(capitalize("😀 soupe", "fr")).toBe("😀 soupe")
    expect(capitalize("𝒶bc", "fr")).toBe("𝒶bc")
  })
})

import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { baseLocale, locales } from "@/paraglide/runtime"

type Messages = Record<string, string>

function load(locale: string): Messages {
  const { $schema: _, ...messages } = JSON.parse(
    readFileSync(`messages/${locale}.json`, "utf8")
  )
  return messages
}

const parameters = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

const base = load(baseLocale)

describe.each(locales)("messages in %s", (locale) => {
  const messages = load(locale)

  it("has exactly the messages of the base language", () => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(base).sort())
  })

  it("uses the same parameters as the base language", () => {
    for (const [key, text] of Object.entries(messages)) {
      expect(parameters(text), key).toEqual(parameters(base[key] ?? ""))
    }
  })

  it("has no empty or padded messages", () => {
    for (const [key, text] of Object.entries(messages)) {
      expect(text.trim(), key).not.toBe("")
      expect(text, key).toBe(text.trim())
    }
  })

  it("uses typographic apostrophes and ellipses", () => {
    for (const [key, text] of Object.entries(messages)) {
      expect(text, key).not.toMatch(/'/)
      expect(text, key).not.toMatch(/\.\.\./)
    }
  })

  it("names its keys in snake case", () => {
    for (const key of Object.keys(messages)) {
      expect(key).toMatch(/^[a-z][a-z0-9_]*$/)
    }
  })
})

describe("French messages", () => {
  it("put a no-break space before double punctuation", () => {
    for (const [key, text] of Object.entries(load("fr"))) {
      expect(text, key).not.toMatch(/ [:;!?»]/)
      expect(text, key).not.toMatch(/« /)
    }
  })
})

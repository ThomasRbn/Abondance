import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createFormatter } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import {
  formatDuration,
  formatQuantity,
  formatServings,
  sourceLink,
  stepSettings,
} from "./format"

const french = createFormatter("fr", { region: "FR", currency: "EUR" })
const english = createFormatter("en", { region: "US", currency: "USD" })
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ")

beforeEach(() => overwriteGetLocale(() => "fr"))
afterEach(() => overwriteGetLocale(() => "fr"))

describe("formatQuantity", () => {
  it.each([
    [{ quantity: 250, unit: "g" }, "250 g"],
    [{ quantity: 1.5, unit: "tbsp" }, "1,5 c. à soupe"],
    [{ quantity: 1500, unit: "ml" }, "1 500 ml"],
    [{ quantity: 3, unit: null }, "3"],
    [{ quantity: 0.5, unit: "piece" }, "0,5 pièce"],
    [{ quantity: 1, unit: "piece" }, "1 pièce"],
    [{ quantity: 2, unit: "piece" }, "2 pièces"],
    [{ quantity: 0.333, unit: "l" }, "0,333 l"],
    [{ quantity: 1, unit: "pinch" }, "1 pincée"],
    [{ quantity: 2, unit: "pinch" }, "2 pincées"],
    [{ quantity: null, unit: "pinch" }, "pincée"],
    [{ quantity: null, unit: null }, ""],
  ] as const)("writes %j as %j", (item, expected) => {
    expect(plain(formatQuantity(item, french))).toBe(expected)
  })

  it("follows the language", () => {
    overwriteGetLocale(() => "en")
    expect(
      plain(formatQuantity({ quantity: 1.5, unit: "pinch" }, english))
    ).toBe("1.5 pinches")
  })
})

describe("formatDuration", () => {
  it.each([
    [10, "10 s"],
    [60, "1 min"],
    [330, "5 min 30 s"],
    [5400, "1 h 30 min"],
    [3601, "1 h 1 s"],
    [604_800, "168 h"],
  ])("writes %i seconds as %j", (seconds, expected) => {
    expect(plain(formatDuration(seconds))).toBe(expected)
  })
})

describe("formatServings", () => {
  it("agrees with the number", () => {
    expect(formatServings(1)).toBe("1 personne")
    expect(formatServings(4)).toBe("4 personnes")
  })
})

describe("stepSettings", () => {
  const none = {
    text: "Cuire",
    appliance: null,
    temperature: null,
    speed: null,
    duration: null,
    program: null,
  }

  it("lists only what is set", () => {
    expect(stepSettings(none)).toEqual([])
    expect(
      stepSettings({
        ...none,
        temperature: 100,
        speed: "2",
        duration: 300,
      }).map(plain)
    ).toEqual(["100 °C", "vitesse 2", "5 min"])
  })
})

describe("sourceLink", () => {
  it("links to web pages", () => {
    expect(sourceLink("https://www.example.com/soupe?a=1")).toEqual({
      href: "https://www.example.com/soupe?a=1",
      host: "example.com",
    })
  })

  it.each([
    "Carnet, page 12",
    "javascript:alert(1)",
    "JAVASCRIPT:alert('https://example.com')",
    "data:text/html,<script>",
    "https://",
    "http://[bad",
    "example.com",
  ])("does not link %j", (source) => {
    expect(sourceLink(source)).toBeNull()
  })
})

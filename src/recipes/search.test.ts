import { describe, expect, it } from "vitest"
import type { RecipeSummary } from "./recipes.schema"
import {
  applianceOptions,
  isFiltering,
  matchesFilters,
  noFilters,
  type RecipeFilters,
  sourceName,
  sourceOptions,
} from "./search"

const base: RecipeSummary = {
  id: "1",
  version: 1,
  title: "Poulet rôti",
  servings: 4,
  duration: 60,
  appliance: "Four",
  source: "Carnet bleu, page 12",
  favorite: true,
  photoId: null,
  status: "approved",
  ingredientNames: ["Poulet fermier", "Citron", "Œufs"],
  appliances: ["Four", "Robot cuiseur"],
}

const passes = (
  filters: Partial<RecipeFilters>,
  changes: Partial<RecipeSummary> = {}
) => matchesFilters({ ...base, ...changes }, { ...noFilters, ...filters })

describe("matchesFilters", () => {
  it.each([
    "",
    "   ",
    "ROTI",
    "rôti",
    "citron",
    "oeuf",
    "œuf",
    "citron poulet",
    "  roti   cit ",
  ])("finds it with “%s”", (search) => {
    expect(passes({ search })).toBe(true)
  })

  it.each(["boeuf", "poulet basilic", ".*", "(", "carnet"])(
    "does not find it with “%s”",
    (search) => {
      expect(passes({ search })).toBe(false)
    }
  )

  it("counts the chosen time in, and leaves out recipes without one", () => {
    expect(passes({ maxDuration: 60 })).toBe(true)
    expect(passes({ maxDuration: 45 })).toBe(false)
    expect(passes({ maxDuration: 120 }, { duration: null })).toBe(false)
    expect(passes({}, { duration: null })).toBe(true)
  })

  it("looks at the appliances of the steps too, by their whole name", () => {
    expect(passes({ appliance: "robot cuiseur" })).toBe(true)
    expect(passes({ appliance: "robot" })).toBe(false)
    expect(passes({ appliance: "four" }, { appliances: [] })).toBe(false)
  })

  it("filters by book or website", () => {
    expect(passes({ source: "carnet bleu" })).toBe(true)
    expect(passes({ source: "carnet" })).toBe(false)
    expect(passes({ source: "carnet bleu" }, { source: null })).toBe(false)
    expect(
      passes(
        { source: "example.com" },
        { source: "https://www.example.com/poulet" }
      )
    ).toBe(true)
  })

  it("keeps only favorites when asked", () => {
    expect(passes({ favorite: true })).toBe(true)
    expect(passes({ favorite: true }, { favorite: false })).toBe(false)
    expect(passes({}, { favorite: false })).toBe(true)
  })

  it("needs every filter to match", () => {
    const all = {
      search: "citron",
      maxDuration: 60,
      appliance: "four",
      source: "carnet bleu",
      favorite: true,
    }
    expect(passes(all)).toBe(true)
    for (const wrong of [
      { search: "basilic" },
      { maxDuration: 30 },
      { appliance: "cookeo" },
      { source: "carnet rouge" },
    ]) {
      expect(passes({ ...all, ...wrong }), JSON.stringify(wrong)).toBe(false)
    }
  })
})

describe("isFiltering", () => {
  it("ignores an empty search", () => {
    expect(isFiltering(noFilters)).toBe(false)
    expect(isFiltering({ ...noFilters, search: " " })).toBe(false)
  })

  it.each([
    { search: "a" },
    { maxDuration: 15 },
    { appliance: "four" },
    { source: "carnet" },
    { favorite: true },
  ])("notices %j", (filters) => {
    expect(isFiltering({ ...noFilters, ...filters })).toBe(true)
  })
})

describe("sourceName", () => {
  it.each([
    ["https://www.example.com/a/b?c=1", "example.com"],
    ["Carnet bleu, page 12", "Carnet bleu"],
    ["Carnet bleu p. 12-13", "Carnet bleu"],
    ["Carnet bleu (pages 12 et 13)", "Carnet bleu"],
    ["Carnet bleu - p12", "Carnet bleu"],
    ["Carnet bleu", "Carnet bleu"],
    ["Top 50 des soupes", "Top 50 des soupes"],
    ["Mamie", "Mamie"],
    ["page 12", "page 12"],
    ["https://", "https://"],
  ])("names %j %j", (source, expected) => {
    expect(sourceName(source)).toBe(expected)
  })
})

describe("options", () => {
  const list = (...changes: Partial<RecipeSummary>[]) =>
    changes.map((change) => ({ ...base, ...change }))

  it("offers each appliance once, sorted", () => {
    expect(
      applianceOptions(
        list(
          { appliances: ["Robot"] },
          { appliances: ["Étuve", "robot"] },
          { appliances: [] }
        ),
        "fr"
      )
    ).toEqual([
      { value: "etuve", label: "Étuve" },
      { value: "robot", label: "Robot" },
    ])
  })

  it("offers each book or website once", () => {
    expect(
      sourceOptions(
        list(
          { source: "https://example.com/a" },
          { source: "http://www.example.com/b" },
          { source: "Carnet, p. 1" },
          { source: "carnet, p. 2" },
          { source: null }
        ),
        "fr"
      ).map((option) => option.label)
    ).toEqual(["Carnet", "example.com"])
  })
})

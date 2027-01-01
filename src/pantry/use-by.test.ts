import { expect, it } from "vitest"
import { aisles } from "@/ingredients/aisles"
import { levels, locations } from "./names"
import { expiryOf, type UseBy, whatToUseFirst } from "./use-by"

const product = {
  entered: null,
  aisle: null,
  names: ["Inconnu"],
  location: "fridge",
  level: "full",
  addedAt: new Date(2026, 11, 30, 12),
} as const

it("estimates common fresh products from what they are and where", () => {
  const tomatoes = { ...product, aisle: "produce", names: ["Tomate"] } as const
  expect(expiryOf(tomatoes)).toEqual({ source: "estimated", day: "2027-01-06" })
  expect(expiryOf({ ...tomatoes, location: "cupboard" })).toEqual({
    source: "estimated",
    day: "2027-01-04",
  })
  // Frozen, it keeps for long.
  expect(expiryOf({ ...tomatoes, location: "freezer" })).toBeNull()
  // By the name of its ingredient too.
  expect(
    expiryOf({ ...product, aisle: "dairy", names: ["Bio x6", "Œufs"] })
  ).toEqual({ source: "estimated", day: "2027-01-20" })
})

it("never estimates meat or fish, whatever they are called", () => {
  for (const aisle of ["meat", "fish"] as const) {
    for (const location of locations) {
      for (const level of [...levels, null]) {
        for (const name of ["Poulet", "Œufs", "Beurre", "Tomates"]) {
          expect(
            expiryOf({ ...product, aisle, location, level, names: [name] })
          ).toEqual({ source: "unknown" })
        }
      }
    }
  }
})

it("never estimates a risky product put in the wrong aisle", () => {
  const risky = [
    "Poulet",
    "Saumon",
    "Steak haché",
    "Jambon",
    "Lait cru",
    "Camembert",
    "Graines germées",
    "Salade composée",
    "Beurre cru",
    "Raw milk",
  ]
  for (const aisle of [...aisles, null]) {
    for (const name of risky) {
      expect(expiryOf({ ...product, aisle, names: [name] })?.source).not.toBe(
        "estimated"
      )
    }
  }
})

it("says that the date is unknown when it matters", () => {
  const unknown = { source: "unknown" }
  expect(expiryOf({ ...product, aisle: "dairy" })).toEqual(unknown)
  // Nobody said what it is: it may be meat.
  expect(expiryOf(product)).toEqual(unknown)
  expect(expiryOf({ ...product, location: "cupboard" })).toBeNull()
})

it("does not estimate an opened dairy product", () => {
  const butter = { ...product, aisle: "dairy", names: ["Beurre"] } as const
  expect(expiryOf(butter)?.source).toBe("estimated")
  expect(expiryOf({ ...butter, level: "opened" })).toEqual({
    source: "unknown",
  })
  expect(expiryOf({ ...butter, level: "almost_empty" })).toEqual({
    source: "unknown",
  })
})

it("asks nothing for what keeps for long", () => {
  for (const aisle of ["savory", "spices", "household", "frozen"] as const) {
    for (const location of locations) {
      expect(expiryOf({ ...product, aisle, location })).toBeNull()
    }
  }
})

it("prefers the date on the package to anything else", () => {
  for (const aisle of [...aisles, null]) {
    expect(
      expiryOf({ ...product, aisle, names: ["Œufs"], entered: "2027-02-01" })
    ).toEqual({ source: "entered", day: "2027-02-01" })
  }
})

it("puts first what is passed or ends within three days", () => {
  const item = (
    name: string,
    useBy: UseBy | null,
    location: "fridge" | "freezer" = "fridge"
  ) => ({ name, useBy, location })
  const on = (day: string, source: "entered" | "estimated" = "entered") => ({
    source,
    day,
  })
  const { soon, unknown } = whatToUseFirst(
    [
      item("In four days", on("2027-01-03")),
      item("In three days", on("2027-01-02", "estimated")),
      item("Today", on("2026-12-30")),
      item("Passed", on("2026-12-01")),
      item("Frozen", on("2026-12-01"), "freezer"),
      item("Chicken", { source: "unknown" }),
      item("Frozen chicken", { source: "unknown" }, "freezer"),
      item("Rice", null),
    ],
    "2026-12-30"
  )
  expect(soon.map(({ name }) => name)).toEqual([
    "Passed",
    "Today",
    "In three days",
  ])
  expect(unknown.map(({ name }) => name)).toEqual(["Chicken"])
})

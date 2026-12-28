import { expect, it } from "vitest"
import type { Unit } from "@/recipes/units"
import { isOld, type Level } from "./names"
import { isBelow } from "./restock"

const unknown = { pieceGrams: null, gramsPer100Ml: null }
const home = (quantity: number, unit: Unit | null = "g") => ({
  quantity,
  unit,
  level: null,
})
const about = (level: Level) => ({ quantity: null, unit: null, level })
const almostEmpty = { quantity: null, unit: null }
const less = { quantity: 500, unit: "g" as const }

it("is almost empty without a full, opened or measured package", () => {
  expect(isBelow(almostEmpty, [], unknown)).toBe(true)
  expect(isBelow(almostEmpty, [about("almost_empty")], unknown)).toBe(true)
  for (const other of [about("full"), about("opened"), home(1)]) {
    expect(isBelow(almostEmpty, [about("almost_empty"), other], unknown)).toBe(
      false
    )
  }
})

it("adds up what is measured, in the unit of the level", () => {
  expect(isBelow(less, [home(200), home(0.2, "kg")], unknown)).toBe(true)
  expect(isBelow(less, [home(200), home(0.3, "kg")], unknown)).toBe(false)
  expect(isBelow(less, [home(100), about("almost_empty")], unknown)).toBe(true)
  const eggs = { ...unknown, pieceGrams: 60 }
  expect(isBelow(less, [home(6, null)], eggs)).toBe(true)
})

it("says nothing about what it cannot compare", () => {
  expect(isBelow(less, [home(1, null)], unknown)).toBe(false)
  expect(isBelow(less, [home(100), about("opened")], unknown)).toBe(false)
})

it("trusts the fridge for less long than the rest", () => {
  const now = new Date("2026-12-28T12:00:00Z")
  const ago = (days: number) => new Date(now.getTime() - days * 24 * 3600_000)
  expect(isOld("fridge", ago(14), now)).toBe(false)
  expect(isOld("fridge", ago(15), now)).toBe(true)
  expect(isOld("cupboard", ago(180), now)).toBe(false)
  expect(isOld("freezer", ago(181), now)).toBe(true)
})

import { expect, it } from "vitest"
import { takeFrom } from "./stock"

const unknown = { pieceGrams: null, gramsPer100Ml: null }
const g = (quantity: number) => ({ quantity, unit: "g" as const })
const pieces = (quantity: number) => ({ quantity, unit: null })

it("buys only what is missing", () => {
  expect(takeFrom([g(300)], [g(700)], unknown)).toEqual({
    missing: [g(400)],
    taken: [g(300)],
    left: [],
  })
})

it("leaves at home what is not needed", () => {
  expect(
    takeFrom([{ quantity: 1, unit: "kg" }], [g(200), g(100)], unknown)
  ).toEqual({ missing: [], taken: [g(300)], left: [g(700)] })
  expect(takeFrom([g(300)], [g(300)], unknown)).toEqual({
    missing: [],
    taken: [g(300)],
    left: [],
  })
  expect(takeFrom([g(300)], [], unknown).left).toEqual([g(300)])
})

it("adds up several packages", () => {
  expect(takeFrom([g(0.1), g(0.2)], [g(0.3)], unknown)).toEqual({
    missing: [],
    taken: [g(0.3)],
    left: [],
  })
})

it("converts only when the ingredient says how", () => {
  expect(takeFrom([g(300)], [pieces(4)], unknown)).toEqual({
    missing: [pieces(4)],
    taken: [],
    left: [g(300)],
  })
  const onion = { pieceGrams: 100, gramsPer100Ml: null }
  expect(takeFrom([g(300)], [pieces(4)], onion)).toEqual({
    missing: [pieces(1)],
    taken: [pieces(3)],
    left: [],
  })
  expect(takeFrom([g(500)], [pieces(4)], onion).left).toEqual([g(100)])
})

it("never uses the same stock for two units", () => {
  // Grams and milliliters cannot meet, but pieces weigh something.
  const needs = [{ quantity: 100, unit: "ml" as const }, pieces(2), g(100)]
  const onion = { pieceGrams: 100, gramsPer100Ml: null }
  expect(takeFrom([g(250)], needs, onion)).toEqual({
    missing: [g(50), { quantity: 100, unit: "ml" }],
    taken: [g(250)],
    left: [],
  })
})

it("still needs so little that it rounds to zero", () => {
  expect(takeFrom([], [g(0.0001)], unknown).missing).toEqual([g(0)])
  expect(takeFrom([g(1)], [g(0.0001)], unknown)).toEqual({
    missing: [],
    taken: [],
    left: [g(1)],
  })
})

it("takes nothing without a quantity, on either side", () => {
  const vague = { quantity: null, unit: null }
  expect(takeFrom([vague, g(0)], [g(100)], unknown)).toEqual({
    missing: [g(100)],
    taken: [],
    left: [],
  })
  expect(
    takeFrom([g(100)], [vague, { quantity: 2, unit: "pinch" }], unknown)
  ).toEqual({ missing: [], taken: [], left: [g(100)] })
  expect(takeFrom([], [g(100)], unknown).missing).toEqual([g(100)])
})

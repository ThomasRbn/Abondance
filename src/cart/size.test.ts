import { expect, it } from "vitest"
import { boughtAmount } from "./size"

it("reads how much was bought", () => {
  for (const [size, count, quantity, unit] of [
    ["500 g", 2, 1000, "g"],
    ["1,5 L", 1, 1.5, "l"],
    ["0.75l", 3, 2.25, "l"],
    ["6 x 33 cl", 2, 396, "cl"],
    ["4×125g", 1, 500, "g"],
    ["le pot de 370 gr", 1, 370, "g"],
    ["1 kg (égoutté 500 g)", 1, 1, "kg"],
    ["x6", 2, 12, null],
  ] as const) {
    expect(boughtAmount(size, count), size).toEqual({ quantity, unit })
  }
})

it("does not guess", () => {
  for (const size of [
    null,
    "",
    "la barquette",
    "2 €/kg",
    "6 œufs",
    "0 g",
    "500",
    "12 gousses",
    "999999 kg",
  ]) {
    expect(boughtAmount(size, 1), String(size)).toBeNull()
  }
  expect(boughtAmount("x0", 2)).toBeNull()
  expect(boughtAmount("x999", 999)).toBeNull()
  expect(boughtAmount("500 g", null)).toBeNull()
})

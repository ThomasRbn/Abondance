import { expect, it } from "vitest"
import { dayOfCopy } from "./package-date"

const read = (
  day: number | null,
  month: number | null,
  year: number | null,
  today = "2026-12-30"
) => dayOfCopy({ printed: "", day, month, year }, today)

it("reads a whole date, with a short or a long year", () => {
  expect(read(5, 1, 2027)).toBe("2027-01-05")
  expect(read(5, 1, 27)).toBe("2027-01-05")
  // Passed: people have to know.
  expect(read(5, 1, 2020)).toBe("2020-01-05")
})

it("takes the end of a month without a day", () => {
  expect(read(null, 2, 2028)).toBe("2028-02-29")
  expect(read(null, 2, 2027)).toBe("2027-02-28")
  expect(read(null, 12, 27)).toBe("2027-12-31")
})

it("finds the year of a day near today only", () => {
  expect(read(5, 1, null)).toBe("2027-01-05")
  expect(read(28, 12, null)).toBe("2026-12-28")
  expect(read(28, 12, null, "2027-01-02")).toBe("2026-12-28")
  expect(read(15, 7, null)).toBeNull()
  expect(read(null, 1, null)).toBeNull()
})

it("refuses what is no date rather than guess", () => {
  expect(read(null, null, null)).toBeNull()
  expect(read(5, null, 2027)).toBeNull()
  expect(read(30, 2, 2027)).toBeNull()
  expect(read(31, 4, 27)).toBeNull()
  expect(read(5, 1, 1027)).toBeNull()
  expect(read(0, 1, 2027)).toBeNull()
  expect(read(32, 1, 2027)).toBeNull()
  expect(read(5, 0, 2027)).toBeNull()
  expect(read(null, 13, 2027)).toBeNull()
  expect(read(1.5, 1, 2027)).toBeNull()
  expect(read(5, 1, -3)).toBeNull()
  expect(read(5, 1, 20_270)).toBeNull()
})

import { describe, expect, it } from "vitest"
import { addDays, daySchema, firstDayOf, today, weekStart } from "./week"

describe("days", () => {
  it("adds days across months, years and clock changes", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29")
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30")
    expect(addDays("2026-10-26", -2)).toBe("2026-10-24")
  })

  it("finds the first day of a week", () => {
    expect(weekStart("2026-12-19", 1)).toBe("2026-12-14")
    expect(weekStart("2026-12-14", 1)).toBe("2026-12-14")
    expect(weekStart("2026-12-20", 1)).toBe("2026-12-14")
    expect(weekStart("2026-12-19", 7)).toBe("2026-12-13")
    expect(weekStart("2026-12-20", 7)).toBe("2026-12-20")
    expect(weekStart("2027-01-01", 1)).toBe("2026-12-28")
  })

  it("knows where weeks start", () => {
    expect(firstDayOf("FR")).toBe(1)
    expect(firstDayOf("US")).toBe(7)
    expect(firstDayOf("EG")).toBe(6)
  })

  it("uses the local day, not the one in UTC", () => {
    expect(today(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05")
    expect(today(new Date(2026, 0, 5, 23, 55))).toBe("2026-01-05")
  })

  it.each(["2026-02-30", "2026-1-1", "1999-12-31", "3000-01-01", "", 5, null])(
    "refuses %j",
    (value) => expect(daySchema.safeParse(value).success).toBe(false)
  )
})

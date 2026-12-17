import { describe, expect, it } from "vitest"
import { cn } from "./utils"

describe("cn", () => {
  it("keeps the last conflicting Tailwind class", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4")
  })

  it("ignores falsy values", () => {
    expect(cn("flex", false, undefined, "gap-2")).toBe("flex gap-2")
  })
})

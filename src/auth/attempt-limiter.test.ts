import { describe, expect, it } from "vitest"
import { createAttemptLimiter } from "./attempt-limiter"

function setup(options: { maxKeys?: number } = {}) {
  let time = 1_000_000
  const limiter = createAttemptLimiter({
    maxFailures: 3,
    windowMs: 1000,
    now: () => time,
    ...options,
  })
  return {
    limiter,
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe("createAttemptLimiter", () => {
  it("refuses attempts past the limit until the window ends", () => {
    const { limiter, advance } = setup()
    for (let i = 0; i < 3; i++) expect(limiter.reserve("a")).not.toBeNull()
    expect(limiter.reserve("a")).toBeNull()
    advance(999)
    expect(limiter.reserve("a")).toBeNull()
    advance(1)
    expect(limiter.reserve("a")).not.toBeNull()
  })

  it("counts each key on its own", () => {
    const { limiter } = setup()
    for (let i = 0; i < 4; i++) limiter.reserve("a")
    expect(limiter.reserve("a")).toBeNull()
    expect(limiter.reserve("b")).not.toBeNull()
  })

  it("forgets failures after a success", () => {
    const { limiter } = setup()
    limiter.reserve("a")
    limiter.reserve("a")
    limiter.reserve("a")?.succeed()
    for (let i = 0; i < 3; i++) expect(limiter.reserve("a")).not.toBeNull()
    expect(limiter.reserve("a")).toBeNull()
  })

  it("does not count cancelled attempts", () => {
    const { limiter } = setup()
    for (let i = 0; i < 10; i++) limiter.reserve("a")?.cancel()
    for (let i = 0; i < 3; i++) expect(limiter.reserve("a")).not.toBeNull()
    expect(limiter.reserve("a")).toBeNull()
  })

  it("keeps a later window when an attempt from an earlier one ends", () => {
    const { limiter, advance } = setup()
    const slow = limiter.reserve("a")
    const cancelled = limiter.reserve("a")
    advance(1000)
    for (let i = 0; i < 3; i++) limiter.reserve("a")
    slow?.succeed()
    cancelled?.cancel()
    expect(limiter.reserve("a")).toBeNull()
  })

  it("stays within its memory limit, dropping expired then oldest keys", () => {
    const { limiter, advance } = setup({ maxKeys: 2 })
    limiter.reserve("old")
    advance(1000)
    for (let i = 0; i < 3; i++) limiter.reserve("a")
    limiter.reserve("b")
    expect(limiter.size()).toBe(2)
    expect(limiter.reserve("a")).toBeNull()
    limiter.reserve("c")
    expect(limiter.size()).toBe(2)
    expect(limiter.reserve("a")).not.toBeNull()
  })
})

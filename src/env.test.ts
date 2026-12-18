import { describe, expect, it } from "vitest"
import { readEnv, readVersion } from "./env"

describe("readEnv", () => {
  it("accepts a PostgreSQL URL", () => {
    const env = readEnv({
      DATABASE_URL: "postgres://user:pass@db:5432/abondance",
    })
    expect(env.DATABASE_URL).toBe("postgres://user:pass@db:5432/abondance")
  })

  it("names the missing or invalid setting", () => {
    expect(() => readEnv({})).toThrow(/DATABASE_URL/)
    expect(() => readEnv({ DATABASE_URL: "mysql://db/abondance" })).toThrow(
      /DATABASE_URL/
    )
  })
})

describe("readVersion", () => {
  it("reports a development build by default", () => {
    expect(readVersion({})).toEqual({
      version: "dev",
      commit: null,
      builtAt: null,
    })
  })

  it("reports the build information", () => {
    expect(
      readVersion({
        APP_VERSION: "sha-abc1234",
        APP_COMMIT: "abc1234",
        APP_BUILT_AT: "2026-12-18T17:00:00Z",
      })
    ).toEqual({
      version: "sha-abc1234",
      commit: "abc1234",
      builtAt: "2026-12-18T17:00:00Z",
    })
  })
})

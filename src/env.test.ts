import { describe, expect, it } from "vitest"
import { readEnv, readVersion } from "./env"

describe("readEnv", () => {
  it("accepts a PostgreSQL URL", () => {
    const env = readEnv({
      DATABASE_URL: "postgres://user:pass@db:5432/abondance",
    })
    expect(env.DATABASE_URL).toBe("postgres://user:pass@db:5432/abondance")
  })

  it("accepts both PostgreSQL schemes", () => {
    for (const url of [
      "postgres://db/abondance",
      "postgresql://db/abondance",
      "postgres://user@[::1]:5432/abondance",
      "postgres://user:p%40ss%2Fw0rd@db/abondance?sslmode=require",
      // A Unix socket: no host in the URL.
      "postgres:///abondance?host=/var/run/postgresql",
    ]) {
      expect(readEnv({ DATABASE_URL: url }).DATABASE_URL).toBe(url)
    }
  })

  it("names the missing or invalid setting", () => {
    expect(() => readEnv({})).toThrow(/DATABASE_URL/)
    expect(() => readEnv({ DATABASE_URL: "mysql://db/abondance" })).toThrow(
      /DATABASE_URL/
    )
  })

  it("rejects values that are not database URLs", () => {
    for (const url of [
      "",
      " ",
      "db:5432",
      "localhost",
      "http://db/abondance",
      "postgres",
      "file:///var/lib/postgresql",
      "redis://db:6379",
    ]) {
      expect(() => readEnv({ DATABASE_URL: url }), url).toThrow(
        /Invalid configuration/
      )
    }
  })

  it("never prints the password of an invalid URL", () => {
    const secret = "s3cr3t-password-value"
    try {
      readEnv({ DATABASE_URL: `mysql://abondance:${secret}@db/abondance` })
      expect.unreachable()
    } catch (error) {
      expect(String(error)).not.toContain(secret)
    }
  })

  it("ignores unrelated variables", () => {
    expect(
      readEnv({ DATABASE_URL: "postgres://db/abondance", PATH: "/usr/bin" })
    ).toEqual({ DATABASE_URL: "postgres://db/abondance" })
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

  it("treats empty values as unset", () => {
    expect(
      readVersion({ APP_VERSION: "", APP_COMMIT: "", APP_BUILT_AT: "" })
    ).toEqual({ version: "dev", commit: null, builtAt: null })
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

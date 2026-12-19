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
    ).toEqual({
      DATABASE_URL: "postgres://db/abondance",
      AUTH_SECRET: undefined,
      APP_URL: undefined,
    })
  })

  it("treats empty AUTH_SECRET and APP_URL as unset", () => {
    expect(
      readEnv({
        DATABASE_URL: "postgres://db/abondance",
        AUTH_SECRET: "   ",
        APP_URL: "",
      })
    ).toEqual({
      DATABASE_URL: "postgres://db/abondance",
      AUTH_SECRET: undefined,
      APP_URL: undefined,
    })
  })

  it("accepts a valid AUTH_SECRET and APP_URL", () => {
    const secret = "a".repeat(32)
    expect(
      readEnv({
        DATABASE_URL: "postgres://db/abondance",
        AUTH_SECRET: secret,
        APP_URL: "https://abondance.example.com",
      })
    ).toEqual({
      DATABASE_URL: "postgres://db/abondance",
      AUTH_SECRET: secret,
      APP_URL: "https://abondance.example.com",
    })
  })

  it("rejects a short AUTH_SECRET without leaking it", () => {
    const shortSecret = "too-short-secret-value"
    try {
      readEnv({
        DATABASE_URL: "postgres://db/abondance",
        AUTH_SECRET: shortSecret,
      })
      expect.unreachable()
    } catch (error) {
      expect(String(error)).toMatch(/AUTH_SECRET/)
      expect(String(error)).not.toContain(shortSecret)
    }
  })

  it("rejects invalid APP_URL values", () => {
    for (const url of [
      "ftp://abondance.example.com",
      "javascript:alert(1)",
      "abondance.example.com",
    ]) {
      expect(
        () =>
          readEnv({
            DATABASE_URL: "postgres://db/abondance",
            APP_URL: url,
          }),
        url
      ).toThrow(/APP_URL/)
    }
  })
})

describe("APP_ROLE", () => {
  const read = (APP_ROLE?: string) =>
    readEnv({ DATABASE_URL: "postgres://localhost/abondance", APP_ROLE })
      .APP_ROLE

  it("is web, worker, or both when empty", () => {
    expect(read("web")).toBe("web")
    expect(read(" worker ")).toBe("worker")
    expect(read("")).toBeUndefined()
    expect(read()).toBeUndefined()
  })

  it("refuses anything else", () => {
    expect(() => read("Worker")).toThrow(/APP_ROLE/)
  })
})

describe("S3 settings", () => {
  const s3 = {
    S3_ENDPOINT: "https://s3.example.com",
    S3_BUCKET: "abondance",
    S3_ACCESS_KEY_ID: "key",
    S3_SECRET_ACCESS_KEY: "s3cr3t-value",
  }
  const read = (settings: Record<string, string>) =>
    readEnv({ DATABASE_URL: "postgres://db/abondance", ...settings })

  it("are optional, and empty ones do not count", () => {
    const empty = Object.fromEntries(Object.keys(s3).map((name) => [name, ""]))
    expect(read({ ...empty, S3_REGION: " " }).S3_ENDPOINT).toBeUndefined()
  })

  it("are read together, with or without a region", () => {
    expect(read(s3)).toMatchObject(s3)
    expect(read({ ...s3, S3_REGION: "eu-west-3" }).S3_REGION).toBe("eu-west-3")
  })

  it.each(Object.keys(s3))("names %s when it is missing", (name) => {
    try {
      read({ ...s3, [name]: "" })
      expect.unreachable()
    } catch (error) {
      expect(String(error)).toContain(name)
      expect(String(error)).not.toContain("s3cr3t-value")
    }
  })

  it("refuses a region alone, and an endpoint that is not a web address", () => {
    expect(() => read({ S3_REGION: "eu-west-3" })).toThrow(/S3_ENDPOINT/)
    expect(() => read({ ...s3, S3_ENDPOINT: "s3.example.com" })).toThrow(
      /S3_ENDPOINT/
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

import { describe, expect, it } from "vitest"
import { isHttpsRequest } from "./cookies.server"

describe("isHttpsRequest", () => {
  it("returns true when X-Forwarded-Proto is https", () => {
    expect(
      isHttpsRequest(new Headers({ "x-forwarded-proto": "https" }), {})
    ).toBe(true)
  })

  it("uses the first value in a comma-separated X-Forwarded-Proto chain", () => {
    expect(
      isHttpsRequest(new Headers({ "x-forwarded-proto": "https, http" }), {})
    ).toBe(true)
    expect(
      isHttpsRequest(new Headers({ "x-forwarded-proto": "http, https" }), {
        APP_URL: "https://abondance.example.com",
      })
    ).toBe(false)
  })

  it("falls back to APP_URL when X-Forwarded-Proto is absent", () => {
    expect(
      isHttpsRequest(new Headers(), {
        APP_URL: "https://abondance.example.com",
      })
    ).toBe(true)
    expect(
      isHttpsRequest(new Headers(), {
        APP_URL: "http://127.0.0.1:3000",
      })
    ).toBe(false)
  })

  it("defaults to false over plain HTTP with no APP_URL", () => {
    expect(isHttpsRequest(new Headers(), {})).toBe(false)
  })
})

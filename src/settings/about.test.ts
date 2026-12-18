import { describe, expect, it } from "vitest"
import { createFormatter } from "@/lib/regional"
import { formatAbout } from "./about"

describe("formatAbout", () => {
  const fr = createFormatter("fr", { region: "FR", currency: "EUR" })
  const en = createFormatter("en", { region: "US", currency: "USD" })

  it("formats a valid build timestamp in the household locale", () => {
    const raw = {
      version: "sha-59d7099",
      commit: "59d70990c4df880322aca132c9817e9b2bc46c71",
      builtAt: "2026-12-18T20:36:56.800Z",
    }
    expect(formatAbout(raw, fr.date)).toEqual({
      version: "sha-59d7099",
      commit: "59d70990c4df880322aca132c9817e9b2bc46c71",
      builtAt: fr.date(new Date("2026-12-18T20:36:56.800Z"), "medium"),
    })
    expect(formatAbout(raw, en.date).builtAt).toBe(
      en.date(new Date("2026-12-18T20:36:56.800Z"), "medium")
    )
  })

  it("keeps null fields in development", () => {
    expect(
      formatAbout({ version: "dev", commit: null, builtAt: null }, fr.date)
    ).toEqual({
      version: "dev",
      commit: null,
      builtAt: null,
    })
  })

  it("drops an unparseable build timestamp instead of throwing", () => {
    expect(
      formatAbout(
        { version: "sha-1234567", commit: "1234567", builtAt: "not-a-date" },
        fr.date
      )
    ).toEqual({
      version: "sha-1234567",
      commit: "1234567",
      builtAt: null,
    })
  })
})

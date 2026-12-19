import { describe, expect, it } from "vitest"
import { providerInputSchema } from "./ai.schema"

const parse = (change: object) =>
  providerInputSchema.safeParse({
    id: null,
    name: "Gemini",
    url: "https://ai.example/v1",
    key: null,
    ...change,
  })

describe("providerInputSchema", () => {
  it("accepts online and local addresses, without their final slash", () => {
    expect(parse({ url: "https://ai.example/v1/" }).data?.url).toBe(
      "https://ai.example/v1"
    )
    expect(parse({ url: "http://192.168.1.10:11434/v1" }).success).toBe(true)
  })

  it.each([
    "",
    "ai.example",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://me:secret@ai.example",
    "https://ai.example/v1?key=1",
    "https://ai.example/#a",
    "https://ai.example/v1?",
    "https://ai.example/v1#",
  ])("refuses the address %j", (url) => {
    expect(parse({ url }).success).toBe(false)
  })

  it("refuses a key that cannot go in a header, without repeating it", () => {
    for (const key of ["", "abc\ndef", "clé"]) {
      const result = parse({ key })
      expect(result.success).toBe(false)
      if (key) expect(JSON.stringify(result.error)).not.toContain(key)
    }
    expect(parse({ key: " abc " }).data?.key).toBe("abc")
  })
})

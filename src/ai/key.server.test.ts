import { describe, expect, it } from "vitest"
import { decryptKey, encryptKey } from "./key.server"

const secret = "s".repeat(40)

describe("the encryption of AI keys", () => {
  it("gives the key back with the same secret only", () => {
    const encrypted = encryptKey("my-key", secret)
    expect(decryptKey(encrypted, secret)).toBe("my-key")
    expect(decryptKey(encrypted, "t".repeat(40))).toBeNull()
  })

  it("hides the key, differently each time", () => {
    const encrypted = encryptKey("my-key", secret)
    expect(Buffer.from(encrypted, "base64").toString("latin1")).not.toContain(
      "my-key"
    )
    expect(encryptKey("my-key", secret)).not.toBe(encrypted)
  })

  it("refuses an altered or truncated value", () => {
    const bytes = Buffer.from(encryptKey("my-key", secret), "base64")
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1
    expect(decryptKey(bytes.toString("base64"), secret)).toBeNull()
    for (const value of ["", "AAAA"]) {
      expect(decryptKey(value, secret)).toBeNull()
    }
  })
})

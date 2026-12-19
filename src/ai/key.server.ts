import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto"
import { resolveAuthSecret } from "@/auth/secret.server"

// Keys are encrypted with the server's secret, which is not in the database:
// a leaked database dump does not give them away.

const encryptionKey = (secret: string) =>
  new Uint8Array(hkdfSync("sha256", secret, "", "abondance.ai-key", 32))

export function encryptKey(key: string, secret = resolveAuthSecret()): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv)
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")
}

/** Null when the secret has changed since, or the value was altered. */
export function decryptKey(
  encrypted: string,
  secret = resolveAuthSecret()
): string | null {
  const bytes = Buffer.from(encrypted, "base64")
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(secret),
      bytes.subarray(0, 12),
      { authTagLength: 16 }
    )
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]).toString("utf8")
  } catch {
    return null
  }
}

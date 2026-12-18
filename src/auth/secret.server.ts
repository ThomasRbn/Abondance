import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const MIN_SECRET_LENGTH = 32
const SECRET_FILENAME = ".auth-secret"

let cachedSecret: string | null = null

/**
 * Resolves the secret used to sign Better Auth session cookies:
 * 1. AUTH_SECRET from the environment (if set).
 * 2. A persisted random secret in `<dataDir>/.auth-secret` (mode 0600),
 *    created atomically on first start so sessions survive container restarts
 *    and upgrades without requiring manual .env changes.
 * 3. An ephemeral random secret in memory when no writable data folder exists
 *    (for local development and tests).
 */
export function resolveAuthSecret(
  env: Record<string, string | undefined> = process.env,
  dataDir = env.DATA_DIR || "/data"
): string {
  const fromEnv = env.AUTH_SECRET?.trim()
  if (fromEnv) {
    if (fromEnv.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters long.`
      )
    }
    return fromEnv
  }

  if (cachedSecret) return cachedSecret

  if (dataDir && existsSync(dataDir) && statSync(dataDir).isDirectory()) {
    const file = join(dataDir, SECRET_FILENAME)
    const existing = readPersistedSecret(file)
    if (existing) {
      cachedSecret = existing
      return existing
    }
    const generated = randomBytes(32).toString("hex")
    try {
      // Exclusive create: two simultaneous starts cannot clobber each other.
      writeFileSync(file, `${generated}\n`, { flag: "wx", mode: 0o600 })
      cachedSecret = generated
      return generated
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        const raced = readPersistedSecret(file)
        if (raced) {
          cachedSecret = raced
          return raced
        }
      }
      // Unwritable folder (e.g. read-only mount): fall back to in-memory secret.
    }
  }

  cachedSecret = randomBytes(32).toString("hex")
  return cachedSecret
}

function readPersistedSecret(file: string): string | null {
  try {
    const value = readFileSync(file, "utf8").trim()
    return value.length >= MIN_SECRET_LENGTH ? value : null
  } catch {
    return null
  }
}

/** Resets the in-process cache; for tests only. */
export function resetCachedAuthSecret() {
  cachedSecret = null
}

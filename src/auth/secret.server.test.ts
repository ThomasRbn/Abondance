import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { resetCachedAuthSecret, resolveAuthSecret } from "./secret.server"

describe("resolveAuthSecret", () => {
  const dirs: string[] = []

  afterEach(() => {
    resetCachedAuthSecret()
    for (const dir of dirs.splice(0)) {
      chmodSync(dir, 0o700)
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function tempDir() {
    const dir = mkdtempSync(join(tmpdir(), "abondance-secret-"))
    dirs.push(dir)
    return dir
  }

  it("uses AUTH_SECRET from the environment when provided", () => {
    const dir = tempDir()
    const secret = "s".repeat(40)
    expect(resolveAuthSecret({ AUTH_SECRET: secret }, dir)).toBe(secret)
  })

  it("rejects an AUTH_SECRET shorter than 32 characters", () => {
    const dir = tempDir()
    expect(() => resolveAuthSecret({ AUTH_SECRET: "too-short" }, dir)).toThrow(
      /at least 32 characters/
    )
  })

  it("persists a generated secret with mode 0600 and reuses it across restarts", () => {
    const dir = tempDir()
    const first = resolveAuthSecret({}, dir)
    expect(first.length).toBeGreaterThanOrEqual(64)

    const file = join(dir, ".auth-secret")
    expect(readFileSync(file, "utf8").trim()).toBe(first)
    expect(statSync(file).mode & 0o777).toBe(0o600)

    resetCachedAuthSecret()
    const second = resolveAuthSecret({}, dir)
    expect(second).toBe(first)
  })

  it("falls back to an ephemeral secret when the data directory does not exist", () => {
    const missing = join(tmpdir(), `abondance-missing-${Date.now()}`)
    const first = resolveAuthSecret({}, missing)
    expect(first.length).toBeGreaterThanOrEqual(64)
    // Cached within the same process.
    expect(resolveAuthSecret({}, missing)).toBe(first)
  })

  it("falls back to an ephemeral secret when the data directory is read-only", () => {
    const dir = tempDir()
    chmodSync(dir, 0o500)
    const secret = resolveAuthSecret({}, dir)
    expect(secret.length).toBeGreaterThanOrEqual(64)
  })
})

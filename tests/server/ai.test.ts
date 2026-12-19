import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createAuth } from "@/auth/auth.server"
import { setupFirstAccount } from "@/auth/auth.service"
import { createDb } from "@/db/client"
import { fakeAiKey, startFakeAi } from "@/test/ai"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { type RunningServer, startServer } from "./harness"

const AUTH_SECRET = "e".repeat(40)

describe.skipIf(!testDatabaseUrl)("AI settings page", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let server: RunningServer
  let ai: Awaited<ReturnType<typeof startFakeAi>>
  let cookie = ""

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    const { db } = connection
    const account = await setupFirstAccount(db, createAuth(db, AUTH_SECRET), {
      username: "thomas",
      password: "test-password-123",
      language: "fr",
    })
    cookie = account.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .join("; ")
    ai = await startFakeAi()
    process.env.AUTH_SECRET = AUTH_SECRET
    const { saveProvider } = await import("@/ai/ai.server")
    await saveProvider(db, {
      id: null,
      name: "Fausse IA",
      url: ai.url,
      key: fakeAiKey,
    })
    server = await startServer({ DATABASE_URL: database.url, AUTH_SECRET })
  })
  afterAll(async () => {
    await server?.stop()
    await ai?.stop()
    await connection?.pool.end()
    await database?.drop()
  })

  it("shows the service but never its key", async () => {
    const response = await fetch(`${server.url}/settings/ai`, {
      headers: { Cookie: cookie },
    })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain("Fausse IA")
    expect(html).toContain("Clé enregistrée")
    expect(html).not.toContain(fakeAiKey)
    expect(html).not.toContain("encryptedKey")
    expect(server.output()).not.toContain(fakeAiKey)
  })

  it("is for signed-in people only", async () => {
    const response = await fetch(`${server.url}/settings/ai`, {
      redirect: "manual",
    })
    expect(response.status).toBeGreaterThanOrEqual(300)
    expect(response.headers.get("location")).toContain("/sign-in")
  })
})

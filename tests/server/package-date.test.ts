import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { saveProvider, saveTask } from "@/ai/ai.server"
import { createAuth } from "@/auth/auth.server"
import { setupFirstAccount } from "@/auth/auth.service"
import { createDb } from "@/db/client"
import { aiProvider, photo } from "@/db/schema"
import { fakeAiKey, startFakeAi } from "@/test/ai"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { type RunningServer, startServer } from "./harness"

const AUTH_SECRET = "e".repeat(40)

describe.skipIf(!testDatabaseUrl)("reading the date on a package", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let server: RunningServer
  let ai: Awaited<ReturnType<typeof startFakeAi>>
  let cookie = ""
  let cleanup = async () => {}

  beforeAll(async () => {
    vi.stubEnv("AUTH_SECRET", AUTH_SECRET)
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    const { db } = connection
    const account = await setupFirstAccount(db, createAuth(db, AUTH_SECRET), {
      username: "someone",
      password: "test-password-123",
      language: "fr",
    })
    cookie = account.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .join("; ")
    ai = await startFakeAi()
    const folder = await localSettings()
    cleanup = folder.cleanup
    server = await startServer({
      DATABASE_URL: database.url,
      AUTH_SECRET,
      ...folder.settings,
    })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await server?.stop()
    await ai?.stop()
    await connection?.pool.end()
    await database?.drop()
    await cleanup()
  })
  beforeEach(async () => {
    ai.requests.length = 0
    await connection.db.delete(aiProvider)
  })

  async function choose(model: string) {
    const input = { id: null, name: "Fake", url: ai.url, key: fakeAiKey }
    const provider = await saveProvider(connection.db, input)
    if (!provider.ok) throw new Error(provider.error)
    const choice = { providerId: provider.id, model, fallbackModel: null }
    await saveTask(connection.db, { task: "read_recipe", choice })
  }
  function send(
    photos: (Uint8Array | string)[],
    headers: Record<string, string> = { cookie, "X-Abondance": "1" }
  ) {
    const body = new FormData()
    for (const data of photos) {
      body.append(
        "photo",
        typeof data === "string" ? data : new File([new Uint8Array(data)], "a")
      )
    }
    return fetch(`${server.url}/api/pantry/date`, {
      method: "POST",
      headers,
      body,
    })
  }

  it("reads it without keeping the photo or sending its location", async () => {
    await choose("good")
    const response = await send([await phonePhoto()])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "read",
      day: "2031-01-05",
      printed: "À consommer jusqu’au 05/01/31",
    })
    expect(ai.requests).toHaveLength(1)
    const sent = JSON.stringify(ai.requests[0]?.body.messages)
    expect(sent).toContain("Country: FR")
    const [, data = ""] = /base64,([^"\\]+)/.exec(sent) ?? []
    expect(data).not.toBe("")
    expect(Buffer.from(data, "base64").includes("SecretPhone")).toBe(false)
    expect(await connection.db.select().from(photo)).toEqual([])
  })

  it("says that there is no date, or why the AI did not answer", async () => {
    const page = await phonePhoto()
    const read = async () => (await send([page])).json()
    expect(await read()).toEqual({ status: "failed", error: "NOT_CONFIGURED" })
    await choose("no-date")
    expect(await read()).toEqual({ status: "none" })
    await choose("limited")
    expect(await read()).toEqual({ status: "failed", error: "RATE_LIMITED" })
    await choose("wrong-format")
    expect(await read()).toEqual({ status: "failed", error: "BAD_RESPONSE" })
  })

  it("refuses anything but one photo from the app", async () => {
    await choose("good")
    const page = await phonePhoto()
    expect((await send([])).status).toBe(400)
    expect((await send([page, page])).status).toBe(400)
    expect((await send(["text"])).status).toBe(400)
    expect((await send([Buffer.from("not a photo")])).status).toBe(422)
    expect((await send([Buffer.alloc(26 * 1024 * 1024)])).status).toBe(413)
    expect((await send([page], { cookie })).status).toBe(415)
    expect((await send([page], { "X-Abondance": "1" })).status).toBe(401)
    expect(ai.requests).toEqual([])
  })
})

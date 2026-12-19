import sharp from "sharp"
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
import { ingredient, photo, recipe, recipeImport } from "@/db/schema"
import type { ImportState } from "@/recipes/import-status"
import { readImport } from "@/recipes/imports.server"
import { readRecipe } from "@/recipes/recipes.server"
import { fakeAiKey, startFakeAi } from "@/test/ai"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { type RunningServer, startServer } from "./harness"

const AUTH_SECRET = "e".repeat(40)

describe.skipIf(!testDatabaseUrl)("reading a recipe on photos", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let server: RunningServer
  let ai: Awaited<ReturnType<typeof startFakeAi>>
  let cookie = ""
  let cleanup = async () => {}
  let start: (role?: "web" | "worker") => Promise<RunningServer>

  beforeAll(async () => {
    vi.stubEnv("AUTH_SECRET", AUTH_SECRET)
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
    const folder = await localSettings()
    cleanup = folder.cleanup
    start = (role) =>
      startServer({
        APP_ROLE: role ?? "",
        DATABASE_URL: database.url,
        AUTH_SECRET,
        ...folder.settings,
      })
    server = await start()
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
    // A pause would outlive its test.
    await connection.db.execute(
      "delete from pgboss.job where state = 'created'"
    )
    await connection.db.delete(recipeImport)
    await connection.db.delete(recipe)
    await connection.db.delete(photo)
  })

  function send(
    files: (Buffer | string)[],
    headers: Record<string, string> = { "X-Abondance": "1" }
  ) {
    const body = new FormData()
    for (const file of files) {
      body.append(
        "page",
        typeof file === "string" ? file : new Blob([new Uint8Array(file)])
      )
    }
    return fetch(`${server.url}/api/recipes/read`, {
      method: "POST",
      headers: { cookie, ...headers },
      body,
    })
  }

  const sendOne = async () => {
    const response = await send([await phonePhoto()])
    expect(response.status).toBe(201)
    const { id }: { id: string } = await response.json()
    return id
  }
  /** Waits for an import to be in this state. */
  const reach = (
    id: string,
    expected: Partial<ImportState>,
    timeout = 10_000
  ) =>
    vi.waitFor(
      async () => {
        const state = await readImport(connection.db, id)
        expect(state).toMatchObject(expected)
        return state
      },
      { timeout, interval: 100 }
    )

  async function choose(model: string, fallbackModel: string | null) {
    const { db } = connection
    const provider = await saveProvider(db, {
      id: null,
      name: "Fake",
      url: ai.url,
      key: fakeAiKey,
    })
    if (!provider.ok) throw new Error(provider.error)
    await saveTask(db, {
      task: "read_recipe",
      choice: { providerId: provider.id, model, fallbackModel },
    })
  }

  it("keeps the pages when no AI is chosen", async () => {
    const id = await sendOne()
    await reach(id, { status: "failed", error: "NOT_CONFIGURED" })
    expect(await connection.db.select().from(photo)).toHaveLength(1)
  })

  it("makes one recipe of two pages, without their location", async () => {
    const { db } = connection
    await choose("good", null)
    const response = await send([
      await phonePhoto(),
      await phonePhoto({ width: 300, height: 500 }),
    ])
    expect(response.headers.get("cache-control")).toBe("no-store")
    const { id } = await response.json()
    const state = await reach(id, { status: "done" })

    expect(ai.requests).toHaveLength(1)
    const sent = [
      ...JSON.stringify(ai.requests[0]?.body.messages).matchAll(
        /data:image\/webp;base64,([^"]+)/g
      ),
    ].map(([, data = ""]) => Buffer.from(data, "base64"))
    const sizes = []
    for (const data of sent) {
      const { width, height, exif } = await sharp(data).metadata()
      sizes.push([width, height])
      expect(exif).toBeUndefined()
    }
    expect(sizes).toEqual([
      [600, 400],
      [300, 500],
    ])
    // Kept with its pages, for someone to check.
    const saved = await readRecipe(db, state?.recipeId ?? "")
    expect(saved).toMatchObject({
      title: "Salade de lentilles",
      status: "to_review",
    })
    expect(saved?.pageIds).toHaveLength(2)
    const page = await fetch(
      `${server.url}/api/photos/${saved?.pageIds[1]}/large`,
      { headers: { cookie } }
    )
    const { width, height } = await sharp(
      Buffer.from(await page.arrayBuffer())
    ).metadata()
    expect([width, height]).toEqual([300, 500])
    expect(await db.select().from(ingredient)).toEqual([])
  })

  it("reads with the fallback model", async () => {
    await choose("broken", "good")
    await reach(await sendOne(), { status: "done" })
    expect(ai.requests.map(({ body }) => body.model)).toEqual([
      "broken",
      "good",
    ])
  })

  it.each([
    ["is updated", "SIGTERM"],
    ["crashes", "SIGKILL"],
  ] as const)(
    "goes on with every import when the server %s",
    async (_, signal) => {
      await choose("silent", null)
      const ids = [await sendOne(), await sendOne()]
      await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
      await server.stop(signal)
      await choose("good", null)
      server = await start()
      for (const id of ids) await reach(id, { status: "done" }, 100_000)
      // No page was lost, and none was read into two recipes.
      expect(await connection.db.select().from(recipe)).toHaveLength(2)
      expect(await connection.db.select().from(photo)).toHaveLength(2)
    },
    120_000
  )

  it("leaves the reading to the worker when there is one", async () => {
    await choose("good", null)
    await server.stop()
    server = await start("web")
    const id = await sendOne()
    // Longer than it takes to look for work.
    await new Promise((resolve) => setTimeout(resolve, 2500))
    expect(ai.requests).toEqual([])
    expect(await readImport(connection.db, id)).toMatchObject({
      status: "waiting",
    })

    const worker = await start("worker")
    try {
      await reach(id, { status: "done" })
      // For the health check of its container.
      expect((await fetch(`${worker.url}/api/health`)).status).toBe(200)
      // Woken up by the web app.
      await reach(await sendOne(), { status: "done" })
      expect(ai.requests).toHaveLength(2)
    } finally {
      expect(await worker.stop()).toBe(0)
      await server.stop()
      server = await start()
    }
  }, 60_000)

  it("pauses the whole queue at a limit", async () => {
    await choose("limited", null)
    const first = await sendOne()
    await reach(first, {
      status: "waiting",
      error: "RATE_LIMITED",
      retryInMinutes: 1,
    })
    const second = await sendOne()
    // Longer than it takes to look for work.
    await new Promise((resolve) => setTimeout(resolve, 2500))
    expect(ai.requests).toHaveLength(1)
    expect(await readImport(connection.db, second)).toMatchObject({
      status: "waiting",
      error: null,
    })
  })

  it("refuses anything but one to six photos", async () => {
    const page = await phonePhoto()
    expect((await send([])).status).toBe(400)
    expect((await send(Array(7).fill(page))).status).toBe(400)
    expect((await send(["text"])).status).toBe(400)
    expect((await send([page, Buffer.from("not a photo")])).status).toBe(422)
    expect((await send([Buffer.alloc(26 * 1024 * 1024)])).status).toBe(413)
    expect(ai.requests).toEqual([])
  })

  it("refuses signed-out people and other sites", async () => {
    const page = await phonePhoto()
    const signedOut = { cookie: "", "X-Abondance": "1" }
    expect((await send([page], signedOut)).status).toBe(401)
    expect((await send([page], {})).status).toBe(415)
    const json = await fetch(`${server.url}/api/recipes/read`, {
      method: "POST",
      headers: { cookie, "X-Abondance": "1", "Content-Type": "text/plain" },
      body: "{}",
    })
    expect(json.status).toBe(415)
    const broken = await fetch(`${server.url}/api/recipes/read`, {
      method: "POST",
      headers: {
        cookie,
        "X-Abondance": "1",
        "Content-Type": "multipart/form-data; boundary=x",
      },
      body: "nonsense",
    })
    expect(broken.status).toBe(400)
    expect(ai.requests).toEqual([])
  })
})

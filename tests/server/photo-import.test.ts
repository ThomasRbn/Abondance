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
import { ingredient, photo, recipe } from "@/db/schema"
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

  const readLines = async (response: Response) =>
    (await response.text())
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line))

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

  it("says so when no AI is chosen", async () => {
    const response = await send([await phonePhoto()])
    expect(response.status).toBe(200)
    expect(await readLines(response)).toEqual([
      { answer: { ok: false, error: "NOT_CONFIGURED", detail: null } },
    ])
  })

  it("makes one recipe of two pages, without their location", async () => {
    const { db } = connection
    await choose("good", null)
    const response = await send([
      await phonePhoto(),
      await phonePhoto({ width: 300, height: 500 }),
    ])
    expect(response.headers.get("cache-control")).toBe("no-store")
    const lines = await readLines(response)
    expect(lines).toEqual([
      { step: "read" },
      { answer: { ok: true, recipeId: expect.any(String) } },
    ])
    expect(JSON.stringify(lines)).not.toContain(fakeAiKey)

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
    const saved = await readRecipe(db, lines[1].answer.recipeId)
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

  it("says when it tries the fallback model", async () => {
    await choose("broken", "good")
    expect(await readLines(await send([await phonePhoto()]))).toMatchObject([
      { step: "read" },
      { step: "retry" },
      { answer: { ok: true, recipeId: expect.any(String) } },
    ])
  })

  it("sends the step without waiting for the answer", async () => {
    await choose("silent", null)
    const response = await send([await phonePhoto()])
    const reader = response.body?.getReader()
    const { value } = (await reader?.read()) ?? {}
    expect(new TextDecoder().decode(value)).toBe('{"step":"read"}\n')
    // Sent after the step: it would otherwise arrive during the next test.
    await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
    await reader?.cancel()
  })

  it("saves nothing once the reading is cancelled", async () => {
    const { db } = connection
    await choose("slow", null)
    const response = await send([await phonePhoto()])
    const reader = response.body?.getReader()
    await reader?.read()
    await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
    await reader?.cancel()
    // Asked later and as slow: the first one is over when this one is saved.
    const lines = await readLines(await send([await phonePhoto()]))
    const saved = await db.select({ id: recipe.id }).from(recipe)
    expect(saved).toEqual([{ id: lines.at(-1).answer.recipeId }])
    expect(await db.select().from(photo)).toHaveLength(1)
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

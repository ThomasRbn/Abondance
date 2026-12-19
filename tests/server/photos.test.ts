import { mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createAuth } from "@/auth/auth.server"
import { setupFirstAccount } from "@/auth/auth.service"
import { createDb } from "@/db/client"
import { deletePhoto, savePhoto } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { createRecipe, readRecipe } from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage, storageKinds } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { eventually, type RunningServer, startServer } from "./harness"

const AUTH_SECRET = "p".repeat(40)
const missing = "00000000-0000-4000-8000-000000000000"

const dish = {
  title: "Gratin",
  servings: 2,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: [],
  steps: [],
}

describe.each(storageKinds)(
  "serving photos from a $kind",
  ({ available, createSettings }) => {
    const enabled = available && Boolean(testDatabaseUrl)
    const test = it.skipIf(!enabled)
    let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
    let connection: ReturnType<typeof createDb>
    let server: RunningServer
    let storage: Storage
    let cleanup = async () => {}
    let cookie = ""
    let id = ""
    let incomplete = ""

    async function save(): Promise<string> {
      const result = await savePhoto(connection.db, storage, {
        kind: "dish",
        data: await phonePhoto(),
      })
      if (!result.ok) throw new Error(result.error)
      return result.id
    }

    beforeAll(async () => {
      if (!enabled) return
      database = await createTemporaryDatabase(testDatabaseUrl ?? "")
      await migrateDatabase(database.url)
      connection = createDb(database.url)
      const created = await createSettings()
      cleanup = created.cleanup
      storage = openStorage(created.settings)
      const account = await setupFirstAccount(
        connection.db,
        createAuth(connection.db, AUTH_SECRET),
        { username: "thomas", password: "test-password-123", language: "fr" }
      )
      cookie = account.headers
        .getSetCookie()
        .map((header) => header.split(";")[0])
        .join("; ")
      id = await save()
      incomplete = await save()
      await storage.delete([`photos/${incomplete}/large.webp`])
      server = await startServer({
        DATABASE_URL: database.url,
        AUTH_SECRET,
        ...created.settings,
      })
    })
    afterAll(async () => {
      await server?.stop()
      await connection?.pool.end()
      await database?.drop()
      await cleanup()
    })

    const get = (path: string, headers: Record<string, string> = { cookie }) =>
      fetch(new URL(`/api/photos/${path}`, server.url), { headers })

    test("gives a signed-in person a photo without its location", async () => {
      for (const [size, width] of [
        ["small", 400],
        ["medium", 600],
        ["large", 600],
      ] as const) {
        const response = await get(`${id}/${size}`)
        expect(response.status).toBe(200)
        expect(response.headers.get("content-type")).toBe("image/webp")
        expect(response.headers.get("x-content-type-options")).toBe("nosniff")
        expect(response.headers.get("cache-control")).toBe(
          "private, max-age=86400, immutable"
        )
        const body = Buffer.from(await response.arrayBuffer())
        const metadata = await sharp(body).metadata()
        expect(metadata.width).toBe(width)
        expect(metadata.exif).toBeUndefined()
        expect(body.includes("SecretPhone")).toBe(false)
      }
    })

    test("gives a signed-out visitor nothing, not even a hint", async () => {
      for (const path of [
        `${id}/small`,
        `${id}/large`,
        `${missing}/small`,
        "nonsense/small",
      ]) {
        for (const cookie of ["", "abondance.session_token=forged.signature"]) {
          const response = await get(path, { cookie })
          expect(response.status, path).toBe(401)
          expect(response.headers.get("cache-control")).toBe("no-store")
          expect(await response.text()).toBe("")
        }
      }
    })

    test("answers an unknown photo, size or path with a 404", async () => {
      for (const path of [
        `${missing}/small`,
        `${id}/huge`,
        `${id}/small.webp`,
        "not-an-id/small",
        "..%2F..%2F.auth-secret/small",
        `${id}/..%2F..%2F..%2F.auth-secret`,
        `${incomplete}/large`,
      ]) {
        const response = await get(path)
        expect(response.status, path).toBe(404)
        expect(response.headers.get("cache-control")).toBe("no-store")
      }
      expect((await get(`${incomplete}/small`)).status).toBe(200)
    })

    test("stops serving a photo once it is deleted", async () => {
      const deleted = await save()
      expect((await get(`${deleted}/small`)).status).toBe(200)
      await deletePhoto(connection.db, storage, deleted)
      expect((await get(`${deleted}/small`)).status).toBe(404)
    })

    const upload = (
      recipeId: string,
      body: BodyInit,
      headers: Record<string, string> = {}
    ) =>
      fetch(new URL(`/api/recipes/${recipeId}/photo`, server.url), {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/octet-stream",
          ...headers,
        },
        body,
      })

    test("receives a recipe's photo, then another in its place", async () => {
      const recipeId = await createRecipe(connection.db, dish)
      const photoOf = async () =>
        (await readRecipe(connection.db, recipeId))?.photoId
      const data = new Uint8Array(await phonePhoto())
      expect((await upload(recipeId, data)).status).toBe(204)
      const first = await photoOf()
      expect((await get(`${first}/small`)).status).toBe(200)
      expect((await upload(recipeId, data)).status).toBe(204)
      const second = await photoOf()
      expect(second).not.toBe(first)
      expect((await get(`${first}/small`)).status).toBe(404)
      expect((await get(`${second}/small`)).status).toBe(200)
      expect(await storage.list(`photos/${first}`)).toEqual([])
    })

    test("refuses a photo it should not store, and keeps the former", async () => {
      const recipeId = await createRecipe(connection.db, dish)
      const data = new Uint8Array(await phonePhoto())
      expect((await upload(recipeId, data)).status).toBe(204)
      const before = await readRecipe(connection.db, recipeId)

      const refused = async (status: number, response: Promise<Response>) => {
        const { status: actual, headers } = await response
        expect(actual).toBe(status)
        expect(headers.get("cache-control")).toBe("no-store")
      }
      await refused(401, upload(recipeId, data, { cookie: "" }))
      // What a form on another site could send.
      await refused(
        415,
        upload(recipeId, data, { "content-type": "text/plain" })
      )
      await refused(422, upload(recipeId, "not a photo"))
      await refused(422, upload(recipeId, new Uint8Array()))
      await refused(404, upload(missing, data))
      await refused(404, upload("nonsense", data))
      expect(await readRecipe(connection.db, recipeId)).toEqual(before)
    })

    test("reports photos without their files when it starts", async () => {
      await eventually(async () => {
        expect(server.output()).toContain("Photos without their files (1)")
        expect(server.output()).toContain(incomplete)
      })
      expect(server.output()).not.toContain(id)
    })
  }
)

describe.skipIf(!testDatabaseUrl)("photo storage that fails", () => {
  it("starts and works without its S3 service, except for photos", async () => {
    const database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    const server = await startServer({
      DATABASE_URL: database.url,
      S3_ENDPOINT: "http://127.0.0.1:1",
      S3_BUCKET: "bucket",
      S3_ACCESS_KEY_ID: "key",
      S3_SECRET_ACCESS_KEY: "leaked-secret",
    })
    try {
      const health = await fetch(new URL("/api/health", server.url))
      expect(health.status).toBe(200)
      await eventually(async () =>
        expect(server.output()).toContain("could not be checked")
      )
      expect(server.output()).not.toContain("leaked-secret")
    } finally {
      await server.stop()
      await database.drop()
    }
  })

  it("refuses to start with half of the S3 settings", async () => {
    const server = await startServer(
      {
        DATABASE_URL: testDatabaseUrl ?? "",
        S3_BUCKET: "bucket",
        S3_SECRET_ACCESS_KEY: "leaked-secret",
      },
      { waitForReady: false }
    )
    expect(await server.exited).toBe(1)
    expect(server.output()).toMatch(/S3_ENDPOINT/)
    expect(server.output()).not.toContain("leaked-secret")
  })

  it("answers 503 when a photo cannot be read", async () => {
    const database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    const { settings, cleanup } = await localSettings()
    const { db, pool } = createDb(database.url)
    let server: RunningServer | undefined
    try {
      await migrateDatabase(database.url)
      const account = await setupFirstAccount(db, createAuth(db, AUTH_SECRET), {
        username: "thomas",
        password: "test-password-123",
        language: "fr",
      })
      const saved = await savePhoto(db, openStorage(settings), {
        kind: "dish",
        data: await phonePhoto(),
      })
      if (!saved.ok) throw new Error(saved.error)
      // A folder instead of the file: it is there, but cannot be read.
      const file = join(settings.DATA_DIR, `photos/${saved.id}/small.webp`)
      await rm(file)
      await mkdir(file)
      server = await startServer({
        DATABASE_URL: database.url,
        AUTH_SECRET,
        ...settings,
      })
      const response = await fetch(
        new URL(`/api/photos/${saved.id}/small`, server.url),
        {
          headers: {
            cookie: account.headers
              .getSetCookie()
              .map((header) => header.split(";")[0])
              .join("; "),
          },
        }
      )
      expect(response.status).toBe(503)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(await response.text()).toBe("")
    } finally {
      await server?.stop()
      await pool.end()
      await database.drop()
      await cleanup()
    }
  })
})

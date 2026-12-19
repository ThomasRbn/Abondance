import sharp from "sharp"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createDb } from "@/db/client"
import { photo } from "@/db/schema"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { openStorage, storageKinds } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import {
  checkPhotos,
  deletePhoto,
  readPhoto,
  reportPhotos,
  savePhoto,
} from "./photos.server"
import type { Storage } from "./storage.server"

const missing = "00000000-0000-4000-8000-000000000000"

describe.each(storageKinds)(
  "photos in a $kind",
  ({ available, createSettings }) => {
    const enabled = available && Boolean(testDatabaseUrl)
    const test = it.skipIf(!enabled)
    let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
    let connection: ReturnType<typeof createDb>
    let storage: Storage
    let cleanup = async () => {}
    let data: Buffer
    const db = () => connection.db

    beforeAll(async () => {
      if (!enabled) return
      database = await createTemporaryDatabase(testDatabaseUrl ?? "")
      await migrateDatabase(database.url)
      connection = createDb(database.url)
      data = await phonePhoto()
    })
    beforeEach(async () => {
      if (!enabled) return
      await db().delete(photo)
      const created = await createSettings()
      storage = openStorage(created.settings)
      cleanup = created.cleanup
    })
    afterEach(async () => {
      vi.restoreAllMocks()
      await cleanup()
    })
    afterAll(async () => {
      await connection?.pool.end()
      await database?.drop()
    })

    async function saved(): Promise<string> {
      const result = await savePhoto(db(), storage, { kind: "dish", data })
      if (!result.ok) throw new Error(result.error)
      return result.id
    }

    test("stores a photo without its location", async () => {
      const id = await saved()
      const [row] = await db().select().from(photo)
      expect(row).toMatchObject({ id, kind: "dish", width: 600, height: 400 })
      for (const size of ["small", "medium", "large"] as const) {
        const file = await readPhoto(db(), storage, id, size)
        if (!file) throw new Error(`${size} is missing`)
        const metadata = await sharp(file).metadata()
        expect(metadata.format).toBe("webp")
        expect(metadata.exif).toBeUndefined()
        expect(Buffer.from(file).includes("SecretPhone")).toBe(false)
      }
      expect(await checkPhotos(db(), storage)).toEqual({
        count: 1,
        incomplete: [],
        unknown: [],
      })
    })

    test("stores nothing when the file is refused", async () => {
      expect(
        await savePhoto(db(), storage, {
          kind: "source",
          data: Buffer.from("no"),
        })
      ).toEqual({ ok: false, error: "UNREADABLE" })
      expect(await db().select().from(photo)).toEqual([])
      expect(await storage.list("photos")).toEqual([])
    })

    test("deletes the files with the photo, and only those", async () => {
      const [id, other] = [await saved(), await saved()]
      await deletePhoto(db(), storage, id)
      await deletePhoto(db(), storage, id)
      await deletePhoto(db(), storage, missing)
      expect(await readPhoto(db(), storage, id, "small")).toBeNull()
      expect(await readPhoto(db(), storage, other, "small")).not.toBeNull()
      const files = await storage.list("photos")
      expect(files).toHaveLength(3)
      expect(files.every((key) => key.includes(other))).toBe(true)
    })

    test("leaves nothing behind when a file cannot be written", async () => {
      const broken: Storage = {
        ...storage,
        write: (key, file) =>
          key.endsWith("large.webp")
            ? Promise.reject(new Error("disk full"))
            : storage.write(key, file),
      }
      await expect(
        savePhoto(db(), broken, { kind: "dish", data })
      ).rejects.toThrow("disk full")
      expect(await storage.list("photos")).toEqual([])
      expect(await db().select().from(photo)).toEqual([])
    })

    test("leaves no file behind when the database fails", async () => {
      const other = createDb(database.url)
      await other.pool.end()
      await expect(
        savePhoto(other.db, storage, { kind: "dish", data })
      ).rejects.toThrow()
      expect(await storage.list("photos")).toEqual([])
    })

    test("hides a photo even if its files could not be deleted", async () => {
      const id = await saved()
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      const broken = {
        ...storage,
        delete: () => Promise.reject(new Error("unreachable")),
      }
      await deletePhoto(db(), broken, id)
      expect(log).toHaveBeenCalledOnce()
      expect(await readPhoto(db(), storage, id, "small")).toBeNull()
      expect((await checkPhotos(db(), storage)).unknown).toHaveLength(3)
    })

    test("reports photos without files, and files without a photo", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      const log = vi.spyOn(console, "log").mockImplementation(() => {})
      await reportPhotos(db(), storage)
      expect(log).not.toHaveBeenCalled()

      const [whole, partial, empty] = [
        await saved(),
        await saved(),
        await saved(),
      ]
      await reportPhotos(db(), storage)
      expect(log).toHaveBeenCalledWith(
        "Photos checked: 3, all with their files."
      )
      expect(warn).not.toHaveBeenCalled()

      await storage.delete([`photos/${partial}/medium.webp`])
      await storage.delete(
        ["small", "medium", "large"].map((s) => `photos/${empty}/${s}.webp`)
      )
      const stray = `photos/${missing}/large.webp`
      await storage.write(stray, new Uint8Array([1]))
      const result = await checkPhotos(db(), storage)
      expect(result.count).toBe(3)
      expect(result.incomplete.sort()).toEqual([partial, empty].sort())
      expect(result.unknown).toEqual([stray])

      await reportPhotos(db(), storage)
      const logged = warn.mock.calls.flat().join("\n")
      expect(logged).toContain("Photos without their files (2)")
      expect(logged).toContain(partial)
      expect(logged).toContain("Files without their photo (1)")
      expect(logged).toContain(stray)
      expect(logged).not.toContain(whole)
    })

    test("keeps a long report short", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      for (let i = 0; i < 25; i++) {
        await storage.write(`photos/stray-${i}.webp`, new Uint8Array([1]))
      }
      await reportPhotos(db(), storage)
      expect(warn.mock.calls.flat().join()).toMatch(/\(25\).* and 5 more$/)
    })

    test("goes on when the storage cannot be checked", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {})
      await reportPhotos(db(), {
        ...storage,
        list: () => Promise.reject(new Error("unreachable")),
      })
      expect(error).toHaveBeenCalledOnce()
    })
  }
)

import { mkdir, readdir, symlink, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { join } from "node:path"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  localSettings,
  openStorage,
  s3Settings,
  storageKinds,
  testS3Endpoint,
} from "@/test/storage"
import type { Storage } from "./storage.server"

const bytes = (...values: number[]) => new Uint8Array(values)

describe.each(storageKinds)(
  "storage in a $kind",
  ({ available, createSettings }) => {
    let storage: Storage
    let cleanup = async () => {}

    beforeAll(async () => {
      if (!available) return
      const created = await createSettings()
      storage = openStorage(created.settings)
      cleanup = created.cleanup
    })
    afterAll(() => cleanup())

    const test = it.skipIf(!available)

    test("gives back exactly what was written", async () => {
      const every = Uint8Array.from({ length: 256 }, (_, index) => index)
      const large = new Uint8Array(3_000_000).fill(7)
      await storage.write("photos/a/large.webp", large)
      await storage.write("photos/a/small.webp", every)
      await storage.write("photos/a/empty.webp", bytes())
      const read = async (name: string) =>
        Buffer.from((await storage.read(`photos/a/${name}.webp`)) ?? [])
      expect((await read("large")).equals(large)).toBe(true)
      expect((await read("small")).equals(every)).toBe(true)
      expect(await storage.read("photos/a/empty.webp")).toHaveLength(0)
    })

    test("only sees the bytes it was given, not those around them", async () => {
      const part = bytes(1, 2, 3, 4).subarray(1, 3)
      await storage.write("photos/part/x.webp", part)
      expect([...((await storage.read("photos/part/x.webp")) ?? [])]).toEqual([
        2, 3,
      ])
    })

    test("replaces a file", async () => {
      await storage.write("photos/b/x.webp", bytes(1, 2, 3))
      await storage.write("photos/b/x.webp", bytes(4))
      expect([...((await storage.read("photos/b/x.webp")) ?? [])]).toEqual([4])
    })

    test("finds nothing where there is nothing", async () => {
      expect(await storage.read("photos/none/x.webp")).toBeNull()
      expect(await storage.list("nowhere")).toEqual([])
    })

    test("deletes only what it is asked to, even twice", async () => {
      await storage.write("photos/c/x.webp", bytes(1))
      await storage.write("photos/c/y.webp", bytes(1))
      await storage.write("photos/cc/x.webp", bytes(1))
      await storage.delete(["photos/c/x.webp", "photos/c/none.webp"])
      await storage.delete(["photos/c/x.webp"])
      await storage.delete([])
      expect(await storage.read("photos/c/x.webp")).toBeNull()
      expect(await storage.read("photos/c/y.webp")).not.toBeNull()
      expect(await storage.read("photos/cc/x.webp")).not.toBeNull()
    })

    test("lists one folder, with any name", async () => {
      const keys = ["été & <co>.webp", "a b+c%20.webp", "sub/x.webp"].map(
        (name) => `listed/${name}`
      )
      for (const key of keys) await storage.write(key, bytes(1))
      await storage.write("listed-not/x.webp", bytes(1))
      expect((await storage.list("listed")).sort()).toEqual(keys.sort())
      for (const key of keys) expect(await storage.read(key)).toHaveLength(1)
    })

    test("lists more files than fit in one answer", async () => {
      const keys = Array.from({ length: 1005 }, (_, i) => `many/${i}.webp`)
      for (let i = 0; i < keys.length; i += 50) {
        await Promise.all(
          keys.slice(i, i + 50).map((key) => storage.write(key, bytes(1)))
        )
      }
      expect((await storage.list("many")).sort()).toEqual(keys.sort())
    }, 60_000)

    test("survives the same file written many times at once", async () => {
      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          storage.write("race/x.webp", new Uint8Array(1000).fill(index))
        )
      )
      const read = await storage.read("race/x.webp")
      expect(read).toHaveLength(1000)
      expect(new Set(read).size).toBe(1)
      expect(await storage.list("race")).toEqual(["race/x.webp"])
    })
  }
)

describe("local folder", () => {
  it("leaves nothing behind when a write fails", async () => {
    const { settings, cleanup } = await localSettings()
    try {
      const storage = openStorage(settings)
      // A folder where the file should go: the last step fails.
      await mkdir(join(settings.DATA_DIR, "photos/x.webp"), { recursive: true })
      await expect(storage.write("photos/x.webp", bytes(1))).rejects.toThrow()
      expect(await readdir(join(settings.DATA_DIR, "photos"))).toEqual([
        "x.webp",
      ])
    } finally {
      await cleanup()
    }
  })

  it("removes a photo's folder with its last file", async () => {
    const { settings, cleanup } = await localSettings()
    try {
      const storage = openStorage(settings)
      await storage.write("photos/a/x.webp", bytes(1))
      await storage.delete(["photos/a/x.webp"])
      expect(await readdir(join(settings.DATA_DIR, "photos"))).toEqual([])
    } finally {
      await cleanup()
    }
  })

  it("fails, rather than finding nothing, when a file cannot be read", async () => {
    const { settings, cleanup } = await localSettings()
    try {
      await writeFile(join(settings.DATA_DIR, "file"), "")
      await symlink("loop", join(settings.DATA_DIR, "loop"))
      const storage = openStorage(settings)
      await expect(storage.read("loop")).rejects.toThrow()
      await expect(storage.write("file/x", bytes(1))).rejects.toThrow()
    } finally {
      await cleanup()
    }
  })
})

describe("S3 failures", () => {
  const cleanups: (() => unknown)[] = []
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup()
  })

  const secret = "very-secret-key"
  /** Every operation: none may take a failure for a success. */
  const operations = (settings: Record<string, string>) => {
    const storage = openStorage({
      S3_BUCKET: "bucket",
      S3_ACCESS_KEY_ID: "key",
      S3_SECRET_ACCESS_KEY: secret,
      ...settings,
    })
    return {
      write: () => storage.write("photos/x.webp", bytes(1)),
      read: () => storage.read("photos/x.webp"),
      delete: () => storage.delete(["photos/x.webp"]),
      list: () => storage.list("photos"),
    }
  }

  async function expectAllToFail(
    settings: Record<string, string>,
    message: RegExp
  ) {
    for (const [name, operation] of Object.entries(operations(settings))) {
      const error = await operation().then(
        () => null,
        (reason) => reason
      )
      expect(String(error), name).toMatch(message)
      expect(String(error), name).not.toContain(secret)
    }
  }

  it("says when the service cannot be reached", async () => {
    await expectAllToFail({ S3_ENDPOINT: "http://127.0.0.1:1" }, /fetch failed/)
  })

  it("says when the service is broken, with its reason", async () => {
    const server = createServer((_, response) => {
      response.statusCode = 503
      response.end("<Error><Code>SlowDown</Code></Error>")
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    cleanups.push(() => server.close())
    const address = server.address()
    if (!address || typeof address === "string") throw new Error("no port")
    await expectAllToFail(
      { S3_ENDPOINT: `http://127.0.0.1:${address.port}/` },
      /503 \(SlowDown\)/
    )
  })

  it.skipIf(!testS3Endpoint)("says when the key is refused", async () => {
    const { settings } = await s3Settings()
    await expectAllToFail(
      { ...settings, S3_SECRET_ACCESS_KEY: secret },
      /403 \(SignatureDoesNotMatch\)/
    )
  })

  it.skipIf(!testS3Endpoint)("says when the bucket is missing", async () => {
    const { settings } = await s3Settings()
    const { write, list } = operations({ ...settings, S3_BUCKET: "missing" })
    await expect(write()).rejects.toThrow(/bucket was not found/)
    await expect(list()).rejects.toThrow(/bucket was not found/)
  })
})

import { randomUUID } from "node:crypto"
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import type { Storage } from "./storage.server"

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT"

/** Keeps files in a folder: the default, covered by the nightly backups. */
export function createLocalStorage(root: string): Storage {
  const pathOf = (key: string) => join(root, key)

  return {
    async write(key, data) {
      const path = pathOf(key)
      await mkdir(dirname(path), { recursive: true })
      // Written aside first: a crash or a full disk never leaves half a photo.
      const partial = `${path}.${randomUUID()}.partial`
      try {
        await writeFile(partial, data, { flush: true })
        await rename(partial, path)
      } catch (error) {
        await rm(partial, { force: true })
        throw error
      }
    },

    async read(key) {
      try {
        return await readFile(pathOf(key))
      } catch (error) {
        if (isMissing(error)) return null
        throw error
      }
    },

    async delete(keys) {
      for (const key of keys) await rm(pathOf(key), { force: true })
      for (const folder of new Set(keys.map((key) => dirname(pathOf(key))))) {
        // Leaves the folder if it holds anything else.
        await rmdir(folder).catch(() => {})
      }
    },

    async list(folder) {
      try {
        const entries = await readdir(pathOf(folder), {
          recursive: true,
          withFileTypes: true,
        })
        return entries
          .filter((entry) => !entry.isDirectory())
          .map((entry) =>
            relative(root, join(entry.parentPath, entry.name)).replaceAll(
              sep,
              "/"
            )
          )
      } catch (error) {
        if (isMissing(error)) return []
        throw error
      }
    },
  }
}

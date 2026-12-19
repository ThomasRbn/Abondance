import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { readingModels } from "@/ai/ai.server"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getJobs } from "@/jobs/index.server"
import { getLocale } from "@/paraglide/runtime"
import { getStorage } from "@/photos/storage.server"
import {
  deleteImport,
  listImports,
  readAgain,
  readImport,
  readSecondReading,
  retryImport,
} from "./imports.server"
import { linkSchema } from "./link"
import { importLink } from "./link-import.server"

const idSchema = z.object({ id: z.uuid() })

export const getImports = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return listImports(getDb())
  }
)

export const getImport = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return readImport(getDb(), data.id)
  })

export const retryImportFn = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    const { wakeNow } = await getJobs()
    return { ok: await retryImport(getDb(), data.id, wakeNow) }
  })

export const deleteImportFn = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await deleteImport(getDb(), getStorage(), data.id)
    return { ok: true }
  })

export const importLinkFn = createServerFn({ method: "POST" })
  .validator(linkSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return importLink(getDb(), data.link, getLocale())
  })

export const getReadingModels = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return readingModels(getDb())
  }
)

/** By the id of the recipe. */
export const getSecondReading = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().max(2000) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    // The id comes from the address bar: such a recipe has no reading.
    if (!z.uuid().safeParse(data.id).success) return null
    return readSecondReading(getDb(), data.id)
  })

/** By the id of the recipe. */
export const readAgainFn = createServerFn({ method: "POST" })
  .validator(idSchema.extend({ model: z.string().min(1).max(200) }))
  .handler(async ({ data: { id, model } }) => {
    await requireCurrentSession()
    const { wake } = await getJobs()
    return { ok: await readAgain(getDb(), id, model, getLocale(), wake) }
  })

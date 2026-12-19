import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getJobs } from "@/jobs/index.server"
import { getStorage } from "@/photos/storage.server"
import {
  deleteImport,
  listImports,
  readImport,
  retryImport,
} from "./imports.server"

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

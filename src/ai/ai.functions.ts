import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { providerInputSchema, taskInputSchema } from "./ai.schema"
import {
  deleteProvider,
  readAiSettings,
  saveProvider,
  saveTask,
  testTask,
} from "./ai.server"
import { aiTasks } from "./names"

export const getAiSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return readAiSettings(getDb())
  }
)

export const saveProviderFn = createServerFn({ method: "POST" })
  .validator(providerInputSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return saveProvider(getDb(), data)
  })

export const deleteProviderFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await deleteProvider(getDb(), data.id)
  })

export const saveTaskFn = createServerFn({ method: "POST" })
  .validator(taskInputSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return saveTask(getDb(), data)
  })

export const testTaskFn = createServerFn({ method: "POST" })
  .validator(z.object({ task: z.enum(aiTasks) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return testTask(getDb(), data.task)
  })

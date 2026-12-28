import { createServerFn } from "@tanstack/react-start"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { storeSettingsSchema } from "./store.schema"
import { readStoreSettings, writeStoreSettings } from "./store.server"

export const getStoreSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return readStoreSettings(getDb())
  }
)

export const saveStoreSettingsFn = createServerFn({ method: "POST" })
  .validator(storeSettingsSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await writeStoreSettings(getDb(), data)
  })

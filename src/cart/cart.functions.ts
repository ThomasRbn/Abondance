import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { daySchema } from "@/meals/week"
import { getLocale } from "@/paraglide/runtime"
import { toBuy } from "@/shopping/list"
import { readShoppingList } from "@/shopping/shopping.server"
import { readStoreSettings } from "@/store/store.server"
import { reportInputSchema } from "./cart.schema"
import { readCartRun, saveReport, startCartRun } from "./cart.server"

const daySchemaInput = z.object({ day: daySchema })

export const getCart = createServerFn({ method: "GET" })
  .validator(daySchemaInput)
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    const db = getDb()
    const [run, settings, items] = await Promise.all([
      readCartRun(db),
      readStoreSettings(db),
      readShoppingList(db, day, getLocale()),
    ])
    return { run, settings, left: toBuy(items).length }
  })

export const startCartRunFn = createServerFn({ method: "POST" })
  .validator(daySchemaInput)
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    return startCartRun(getDb(), day, getLocale())
  })

export const saveReportFn = createServerFn({ method: "POST" })
  .validator(reportInputSchema.extend({ day: daySchema }))
  .handler(async ({ data: { day, ...report } }) => {
    await requireCurrentSession()
    return saveReport(getDb(), report, day, getLocale())
  })

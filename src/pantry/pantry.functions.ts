import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { readingModels } from "@/ai/ai.server"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import { linkBarcode, scanBarcode } from "./barcodes.server"
import {
  barcodeSchema,
  changeSchema,
  entrySchema,
  linkSchema,
  putAwaySchema,
  restockSchema,
} from "./pantry.schema"
import {
  addStock,
  changeStock,
  knownNames,
  listStock,
  undoMovement,
} from "./pantry.server"
import { countPurchases, listPurchases, putAway } from "./purchases.server"
import { listRestock, setRestock } from "./restock.server"

export const getPantry = createServerFn({ method: "GET" }).handler(async () => {
  await requireCurrentSession()
  const [items, names, toPutAway, restock, models] = await Promise.all([
    listStock(getDb(), getLocale()),
    knownNames(getDb(), getLocale()),
    countPurchases(getDb()),
    listRestock(getDb(), getLocale()),
    readingModels(getDb()),
  ])
  const canReadDates = models.length > 0
  return { items, names, toPutAway, restock, canReadDates }
})

export const getPurchases = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return listPurchases(getDb())
  }
)

/** What people may add, to type less. */
export const getKnownNames = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return knownNames(getDb(), getLocale())
  }
)

export const scanBarcodeFn = createServerFn({ method: "POST" })
  .validator(z.object({ code: barcodeSchema }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return scanBarcode(getDb(), data.code, getLocale())
  })

export const linkBarcodeFn = createServerFn({ method: "POST" })
  .validator(linkSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return linkBarcode(getDb(), data)
  })

export const putAwayFn = createServerFn({ method: "POST" })
  .validator(putAwaySchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return putAway(getDb(), data)
  })

export const addStockFn = createServerFn({ method: "POST" })
  .validator(entrySchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return addStock(getDb(), data)
  })

export const changeStockFn = createServerFn({ method: "POST" })
  .validator(changeSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return changeStock(getDb(), data)
  })

export const setRestockFn = createServerFn({ method: "POST" })
  .validator(restockSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await setRestock(getDb(), data)
    return { ok: true }
  })

export const undoMovementFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.number().int().min(1).max(2_147_483_647) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return undoMovement(getDb(), data.id)
  })

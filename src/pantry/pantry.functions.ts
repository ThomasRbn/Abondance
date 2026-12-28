import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import { changeSchema, entrySchema } from "./pantry.schema"
import {
  addStock,
  changeStock,
  knownNames,
  listStock,
  undoMovement,
} from "./pantry.server"

export const getPantry = createServerFn({ method: "GET" }).handler(async () => {
  await requireCurrentSession()
  const [items, names] = await Promise.all([
    listStock(getDb(), getLocale()),
    knownNames(getDb(), getLocale()),
  ])
  return { items, names }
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

export const undoMovementFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.number().int().min(1).max(2_147_483_647) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return undoMovement(getDb(), data.id)
  })

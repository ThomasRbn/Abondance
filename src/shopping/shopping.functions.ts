import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { getCurrentUser, requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { setStaple } from "@/ingredients/ingredients.server"
import { ingredientKey } from "@/ingredients/key"
import { type Day, daySchema } from "@/meals/week"
import { restockAnswerSchema } from "@/pantry/pantry.schema"
import { answerRestock, readRestock } from "@/pantry/restock.server"
import { getLocale } from "@/paraglide/runtime"
import type { ShoppingItem } from "./list"
import {
  answerSchema,
  checksSchema,
  editSchema,
  extraSchema,
} from "./shopping.schema"
import {
  addExtra,
  answerStock,
  editItem,
  finishShopping,
  readShoppingList,
  readSuggestions,
  removeExtra,
  saveChecks,
  setToBuy,
  undoAnswer,
} from "./shopping.server"

export type ShoppingData = {
  day: Day
  items: ShoppingItem[]
  /** Names often added by hand. */
  suggestions: string[]
  /** Names of what is running out at home. */
  restock: string[]
  /** When it was read, on the server: the later of two lists is right. */
  readAt: number
}

async function readShopping(day: Day): Promise<ShoppingData> {
  const readAt = Date.now()
  const items = await readShoppingList(getDb(), day, getLocale())
  const suggestions = await readSuggestions(getDb(), items)
  const restock = await readRestock(getDb(), items)
  const isRestock = new Set(restock.map(ingredientKey))
  return {
    day,
    items,
    // Suggested once is enough.
    suggestions: suggestions.filter(
      (name) => !isRestock.has(ingredientKey(name))
    ),
    restock,
    readAt,
  }
}

export const getShoppingList = createServerFn({ method: "GET" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    return readShopping(day)
  })

/** Takes what a device checked off, and returns the list. Null: signed out. */
export const syncShoppingFn = createServerFn({ method: "POST" })
  .validator(z.object({ day: daySchema, checks: checksSchema }))
  .handler(async ({ data: { day, checks } }): Promise<ShoppingData | null> => {
    if (!(await getCurrentUser())) return null
    await saveChecks(getDb(), checks, day, getLocale())
    return readShopping(day)
  })

export const addExtraFn = createServerFn({ method: "POST" })
  .validator(extraSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await addExtra(getDb(), data)
    return { ok: true }
  })

export const answerRestockFn = createServerFn({ method: "POST" })
  .validator(restockAnswerSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await answerRestock(getDb(), data)
    return { ok: true }
  })

export const editItemFn = createServerFn({ method: "POST" })
  .validator(editSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await editItem(getDb(), data)
    return { ok: true }
  })

export const answerStockFn = createServerFn({ method: "POST" })
  .validator(answerSchema.extend({ day: daySchema }))
  .handler(async ({ data: { day, ...answer } }) => {
    await requireCurrentSession()
    return answerStock(getDb(), answer, day, getLocale())
  })

export const undoAnswerFn = createServerFn({ method: "POST" })
  .validator(answerSchema.pick({ name: true }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await undoAnswer(getDb(), data.name)
    return { ok: true }
  })

export const finishShoppingFn = createServerFn({ method: "POST" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await finishShopping(getDb(), data.day, getLocale())
    return { ok: true }
  })

export const removeExtraFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await removeExtra(getDb(), data.id)
    return { ok: true }
  })

export const setToBuyFn = createServerFn({ method: "POST" })
  .validator(
    z.object({ ingredientId: z.uuid(), toBuy: z.boolean(), day: daySchema })
  )
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await setToBuy(getDb(), data.ingredientId, data.toBuy, data.day)
    return { ok: true }
  })

export const setStapleFn = createServerFn({ method: "POST" })
  .validator(z.object({ ingredientId: z.uuid(), staple: z.boolean() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await setStaple(getDb(), data.ingredientId, data.staple)
    return { ok: true }
  })

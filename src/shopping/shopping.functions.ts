import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { setStaple } from "@/ingredients/ingredients.server"
import { daySchema } from "@/meals/week"
import { getLocale } from "@/paraglide/runtime"
import { extraSchema } from "./shopping.schema"
import {
  addExtra,
  readShoppingList,
  readSuggestions,
  removeExtra,
  setToBuy,
} from "./shopping.server"

export const getShoppingList = createServerFn({ method: "GET" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    const items = await readShoppingList(getDb(), day, getLocale())
    return { day, items, suggestions: await readSuggestions(getDb(), items) }
  })

export const addExtraFn = createServerFn({ method: "POST" })
  .validator(extraSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await addExtra(getDb(), data)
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

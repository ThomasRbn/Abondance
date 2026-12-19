import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { setStaple } from "@/ingredients/ingredients.server"
import { daySchema } from "@/meals/week"
import { getLocale } from "@/paraglide/runtime"
import { readShoppingList, setToBuy } from "./shopping.server"

export const getShoppingList = createServerFn({ method: "GET" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    return { day, items: await readShoppingList(getDb(), day, getLocale()) }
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

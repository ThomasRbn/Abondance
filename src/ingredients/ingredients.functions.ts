import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import { aisles } from "./aisles"
import {
  ingredientInputSchema,
  updateIngredientSchema,
} from "./ingredients.schema"
import {
  createIngredient,
  deleteIngredient,
  listIngredients,
  mergeIngredients,
  readIngredient,
  setAisle,
  updateIngredient,
} from "./ingredients.server"

export const getIngredients = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return listIngredients(getDb(), getLocale())
  }
)

export const getIngredient = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().max(2000) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    // The id comes from the address bar: anything else is simply not found.
    if (!z.uuid().safeParse(data.id).success) return null
    return readIngredient(getDb(), data.id, getLocale())
  })

export const createIngredientFn = createServerFn({ method: "POST" })
  .validator(ingredientInputSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return createIngredient(getDb(), data)
  })

export const updateIngredientFn = createServerFn({ method: "POST" })
  .validator(updateIngredientSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return updateIngredient(getDb(), data.id, data.version, data.ingredient)
  })

export const setAisleFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid(), aisle: z.enum(aisles) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await setAisle(getDb(), data.id, data.aisle)
    return { ok: true }
  })

export const mergeIngredientsFn = createServerFn({ method: "POST" })
  .validator(
    z
      .object({ id: z.uuid(), duplicateId: z.uuid() })
      .refine(({ id, duplicateId }) => id !== duplicateId)
  )
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return mergeIngredients(getDb(), data.id, data.duplicateId)
  })

export const deleteIngredientFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return deleteIngredient(getDb(), data.id)
  })

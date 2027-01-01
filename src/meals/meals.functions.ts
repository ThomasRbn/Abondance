import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import {
  cookMeal,
  cookRecipe,
  findMealToCook,
  uncookMeal,
} from "./cooking.server"
import {
  addMealSchema,
  cookMealSchema,
  cookRecipeSchema,
  updateMealSchema,
} from "./meals.schema"
import { addMeal, readWeek, removeMeal, updateMeal } from "./meals.server"
import { daySchema } from "./week"

export const getWeek = createServerFn({ method: "GET" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return readWeek(getDb(), data.day, getLocale())
  })

export const addMealFn = createServerFn({ method: "POST" })
  .validator(addMealSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return addMeal(getDb(), data)
  })

export const updateMealFn = createServerFn({ method: "POST" })
  .validator(updateMealSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return updateMeal(getDb(), data)
  })

export const cookMealFn = createServerFn({ method: "POST" })
  .validator(cookMealSchema.extend({ today: daySchema }))
  .handler(async ({ data: { today, ...meal } }) => {
    await requireCurrentSession()
    return cookMeal(getDb(), meal, today)
  })

export const getMealToCook = createServerFn({ method: "GET" })
  .validator(z.object({ recipeId: z.uuid(), today: daySchema }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    const meal = await findMealToCook(getDb(), data.recipeId, data.today)
    // For a meal nobody planned. Browsers only make ids over HTTPS.
    return { meal, newId: crypto.randomUUID() }
  })

export const cookRecipeFn = createServerFn({ method: "POST" })
  .validator(cookRecipeSchema.extend({ today: daySchema }))
  .handler(async ({ data: { today, ...recipe } }) => {
    await requireCurrentSession()
    return cookRecipe(getDb(), recipe, today)
  })

export const uncookMealFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid(), date: daySchema.nullable().optional() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return uncookMeal(getDb(), data.id, data.date)
  })

export const removeMealFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await removeMeal(getDb(), data.id)
    return { ok: true }
  })

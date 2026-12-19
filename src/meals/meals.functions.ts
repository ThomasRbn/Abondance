import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import { addMealSchema, updateMealSchema } from "./meals.schema"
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

export const removeMealFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await removeMeal(getDb(), data.id)
    return { ok: true }
  })

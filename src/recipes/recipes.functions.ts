import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getLocale } from "@/paraglide/runtime"
import {
  recipeInputSchema,
  type SaveRecipeResult,
  updateRecipeSchema,
} from "./recipes.schema"
import {
  createRecipe,
  deleteRecipe,
  listAppliances,
  listRecipes,
  readRecipe,
  updateRecipe,
} from "./recipes.server"

export const getRecipes = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return listRecipes(getDb(), getLocale())
  }
)

export const getRecipe = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().max(2000) }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    // The id comes from the address bar: anything else is simply not found.
    if (!z.uuid().safeParse(data.id).success) return null
    return readRecipe(getDb(), data.id)
  })

export const getAppliances = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return listAppliances(getDb(), getLocale())
  }
)

export const createRecipeFn = createServerFn({ method: "POST" })
  .validator(recipeInputSchema)
  .handler(async ({ data }): Promise<SaveRecipeResult> => {
    await requireCurrentSession()
    return { ok: true, id: await createRecipe(getDb(), data) }
  })

export const updateRecipeFn = createServerFn({ method: "POST" })
  .validator(updateRecipeSchema)
  .handler(async ({ data }): Promise<SaveRecipeResult> => {
    await requireCurrentSession()
    return updateRecipe(getDb(), data.id, data.version, data.recipe)
  })

export const deleteRecipeFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    await requireCurrentSession()
    await deleteRecipe(getDb(), data.id)
    return { ok: true }
  })

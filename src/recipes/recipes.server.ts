import { and, asc, eq, isNotNull, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import { recipe, recipeIngredient, recipeStep } from "@/db/schema"
import {
  ingredientsOf,
  lockCatalog,
  pruneIngredients,
  resolveIngredients,
} from "@/ingredients/ingredients.server"
import type {
  Recipe,
  RecipeInput,
  RecipeSummary,
  SaveRecipeResult,
} from "./recipes.schema"

/** Every recipe, sorted by title as people of that language expect. */
export async function listRecipes(
  db: Database,
  language: string
): Promise<RecipeSummary[]> {
  const rows = await db
    .select({
      id: recipe.id,
      title: recipe.title,
      servings: recipe.servings,
      duration: recipe.duration,
      appliance: recipe.appliance,
    })
    .from(recipe)
    .orderBy(asc(recipe.createdAt), asc(recipe.id))
  const { compare } = new Intl.Collator(language, { numeric: true })
  return rows.sort((a, b) => compare(a.title, b.title))
}

export function readRecipe(db: Database, id: string): Promise<Recipe | null> {
  // One snapshot: a change by someone else never mixes two versions.
  return db.transaction(
    async (tx) => {
      const [row] = await tx
        .select({
          id: recipe.id,
          version: recipe.version,
          title: recipe.title,
          servings: recipe.servings,
          duration: recipe.duration,
          appliance: recipe.appliance,
          source: recipe.source,
        })
        .from(recipe)
        .where(eq(recipe.id, id))
      if (!row) return null
      const ingredients = await tx
        .select({
          name: recipeIngredient.name,
          quantity: recipeIngredient.quantity,
          unit: recipeIngredient.unit,
        })
        .from(recipeIngredient)
        .where(eq(recipeIngredient.recipeId, id))
        .orderBy(asc(recipeIngredient.position))
      const steps = await tx
        .select({
          text: recipeStep.text,
          appliance: recipeStep.appliance,
          temperature: recipeStep.temperature,
          speed: recipeStep.speed,
          duration: recipeStep.duration,
          program: recipeStep.program,
        })
        .from(recipeStep)
        .where(eq(recipeStep.recipeId, id))
        .orderBy(asc(recipeStep.position))
      return { ...row, ingredients, steps }
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  )
}

async function insertContent(
  tx: Transaction,
  recipeId: string,
  { ingredients, steps }: Pick<RecipeInput, "ingredients" | "steps">
) {
  if (ingredients.length > 0) {
    const idOf = await resolveIngredients(
      tx,
      ingredients.map((item) => item.name)
    )
    await tx.insert(recipeIngredient).values(
      ingredients.map((item, position) => ({
        ...item,
        recipeId,
        position,
        ingredientId: idOf(item.name),
      }))
    )
  }
  if (steps.length > 0) {
    await tx
      .insert(recipeStep)
      .values(steps.map((step, position) => ({ ...step, recipeId, position })))
  }
}

export function createRecipe(
  db: Database,
  { ingredients, steps, ...fields }: RecipeInput
): Promise<string> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    const [row] = await tx
      .insert(recipe)
      .values(fields)
      .returning({ id: recipe.id })
    if (!row) throw new Error("The recipe was not created")
    await insertContent(tx, row.id, { ingredients, steps })
    return row.id
  })
}

/** Replaces a recipe, unless it has changed since the given version. */
export function updateRecipe(
  db: Database,
  id: string,
  version: number,
  { ingredients, steps, ...fields }: RecipeInput
): Promise<SaveRecipeResult> {
  return db.transaction(async (tx): Promise<SaveRecipeResult> => {
    await lockCatalog(tx)
    const [updated] = await tx
      .update(recipe)
      .set({ ...fields, version: sql`${recipe.version} + 1` })
      .where(and(eq(recipe.id, id), eq(recipe.version, version)))
      .returning({ id: recipe.id })
    if (!updated) {
      const [current] = await tx
        .select({ id: recipe.id })
        .from(recipe)
        .where(eq(recipe.id, id))
      return { ok: false, error: current ? "CHANGED" : "DELETED" }
    }
    const former = await ingredientsOf(tx, id)
    await tx.delete(recipeIngredient).where(eq(recipeIngredient.recipeId, id))
    await tx.delete(recipeStep).where(eq(recipeStep.recipeId, id))
    await insertContent(tx, id, { ingredients, steps })
    await pruneIngredients(tx, former)
    return { ok: true, id }
  })
}

/** Deletes a recipe. Does nothing if it is already gone. */
export function deleteRecipe(db: Database, id: string): Promise<void> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    const former = await ingredientsOf(tx, id)
    await tx.delete(recipe).where(eq(recipe.id, id))
    await pruneIngredients(tx, former)
  })
}

/** Appliances already used, to suggest the same spelling. */
export async function listAppliances(
  db: Database,
  language: string
): Promise<string[]> {
  const rows = await db
    .select({ name: recipe.appliance })
    .from(recipe)
    .where(isNotNull(recipe.appliance))
    .union(
      db
        .select({ name: recipeStep.appliance })
        .from(recipeStep)
        .where(isNotNull(recipeStep.appliance))
    )
  return rows
    .flatMap(({ name }) => name ?? [])
    .sort(new Intl.Collator(language).compare)
}

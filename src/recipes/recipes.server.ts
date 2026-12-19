import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import {
  ingredientName,
  photo,
  recipe,
  recipeImport,
  recipeIngredient,
  recipePage,
  recipeStep,
} from "@/db/schema"
import {
  ingredientsOf,
  lockCatalog,
  pruneIngredients,
  resolveIngredients,
} from "@/ingredients/ingredients.server"
import { deletePhotoFiles } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import type {
  Recipe,
  RecipeInput,
  RecipeSummary,
  SaveRecipeResult,
} from "./recipes.schema"
import type { RecipeStatus } from "./status"
import type { ImportRequest } from "./transfer"

/** Each recipe's names, without repeating any. */
function namesByRecipe(rows: { recipeId: string; name: string | null }[]) {
  const names = new Map<string, Set<string>>()
  for (const { recipeId, name } of rows) {
    if (name === null) continue
    const known = names.get(recipeId)
    if (known) known.add(name)
    else names.set(recipeId, new Set([name]))
  }
  return (recipeId: string) => [...(names.get(recipeId) ?? [])]
}

/** Every recipe, sorted by title as people of that language expect. */
export function listRecipes(
  db: Database,
  language: string
): Promise<RecipeSummary[]> {
  return db.transaction(
    async (tx) => {
      const rows = await tx
        .select({
          id: recipe.id,
          version: recipe.version,
          title: recipe.title,
          servings: recipe.servings,
          duration: recipe.duration,
          appliance: recipe.appliance,
          source: recipe.source,
          favorite: recipe.favorite,
          photoId: recipe.photoId,
          status: recipe.status,
        })
        .from(recipe)
        .orderBy(asc(recipe.createdAt), asc(recipe.id))
      const written = await tx
        .select({
          recipeId: recipeIngredient.recipeId,
          name: recipeIngredient.name,
        })
        .from(recipeIngredient)
        .orderBy(asc(recipeIngredient.position))
      const catalog = await tx
        .select({
          recipeId: recipeIngredient.recipeId,
          name: ingredientName.name,
        })
        .from(recipeIngredient)
        .innerJoin(
          ingredientName,
          eq(ingredientName.ingredientId, recipeIngredient.ingredientId)
        )
        .orderBy(asc(recipeIngredient.position), asc(ingredientName.key))
      const steps = await tx
        .select({ recipeId: recipeStep.recipeId, name: recipeStep.appliance })
        .from(recipeStep)
        .where(isNotNull(recipeStep.appliance))
        .orderBy(asc(recipeStep.position))

      const ingredientNames = namesByRecipe([...written, ...catalog])
      const appliances = namesByRecipe([
        ...rows.map((row) => ({ recipeId: row.id, name: row.appliance })),
        ...steps,
      ])
      const { compare } = new Intl.Collator(language, { numeric: true })
      return rows
        .map((row) => ({
          ...row,
          ingredientNames: ingredientNames(row.id),
          appliances: appliances(row.id),
        }))
        .sort((a, b) => compare(a.title, b.title))
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  )
}

/** The photos of the pages a recipe was read on, in order. */
export async function pagesOf(
  tx: Database | Transaction,
  recipeId: string
): Promise<string[]> {
  const rows = await tx
    .select({ id: recipePage.photoId })
    .from(recipePage)
    .where(eq(recipePage.recipeId, recipeId))
    .orderBy(asc(recipePage.position))
  return rows.map(({ id }) => id)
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
          notes: recipe.notes,
          favorite: recipe.favorite,
          photoId: recipe.photoId,
          status: recipe.status,
          toCheck: recipe.toCheck,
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
      const pages = await pagesOf(tx, id)
      return { ...row, ingredients, steps, pageIds: pages }
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  )
}

async function insertContent(
  tx: Transaction,
  recipeId: string,
  { ingredients, steps }: Pick<RecipeInput, "ingredients" | "steps">,
  status: RecipeStatus
) {
  if (ingredients.length > 0) {
    const idOf =
      status === "approved"
        ? await resolveIngredients(
            tx,
            ingredients.map((item) => item.name)
          )
        : () => null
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
  { ingredients, steps, ...fields }: RecipeInput,
  /** What an imported recipe already has. */
  known: { id?: string; favorite?: boolean } = {}
): Promise<string> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    const [row] = await tx
      .insert(recipe)
      .values({ ...fields, ...known })
      .returning({ id: recipe.id })
    if (!row) throw new Error("The recipe was not created")
    await insertContent(tx, row.id, { ingredients, steps }, "approved")
    return row.id
  })
}

/**
 * Saves a recipe read by an AI with the photos of its pages, for someone to
 * check. The catalog does not know it until it is approved.
 */
export async function createRecipeToReview(
  tx: Transaction,
  { ingredients, steps, ...fields }: RecipeInput,
  toCheck: string[],
  photoIds: string[]
): Promise<string> {
  const [row] = await tx
    .insert(recipe)
    .values({ ...fields, toCheck, status: "to_review" })
    .returning({ id: recipe.id })
  if (!row) throw new Error("The recipe was not created")
  const recipeId = row.id
  await insertContent(tx, recipeId, { ingredients, steps }, "to_review")
  if (photoIds.length > 0) {
    await tx
      .insert(recipePage)
      .values(
        photoIds.map((photoId, position) => ({ photoId, recipeId, position }))
      )
  }
  return recipeId
}

/** Replaces a recipe, unless it has changed since the given version. */
export function updateRecipe(
  db: Database,
  id: string,
  version: number,
  { ingredients, steps, ...fields }: RecipeInput,
  { approve, ...extras }: { favorite?: boolean; approve?: boolean } = {}
): Promise<SaveRecipeResult> {
  return db.transaction(async (tx): Promise<SaveRecipeResult> => {
    await lockCatalog(tx)
    const [updated] = await tx
      .update(recipe)
      .set({
        ...fields,
        ...extras,
        ...(approve && { status: "approved", toCheck: [] }),
        version: sql`${recipe.version} + 1`,
      })
      .where(and(eq(recipe.id, id), eq(recipe.version, version)))
      .returning({ status: recipe.status })
    if (!updated) {
      const [current] = await tx
        .select({ id: recipe.id })
        .from(recipe)
        .where(eq(recipe.id, id))
      return { ok: false, error: current ? "CHANGED" : "DELETED" }
    }
    // There is nothing left to compare.
    if (approve) {
      await tx.delete(recipeImport).where(eq(recipeImport.rereadOf, id))
    }
    const former = await ingredientsOf(tx, id)
    await tx.delete(recipeIngredient).where(eq(recipeIngredient.recipeId, id))
    await tx.delete(recipeStep).where(eq(recipeStep.recipeId, id))
    await insertContent(tx, id, { ingredients, steps }, updated.status)
    await pruneIngredients(tx, former)
    return { ok: true, id }
  })
}

/**
 * Saves a recipe from an exported file. Only replaces the one it is told to,
 * and only if it has not changed since.
 */
export async function importRecipe(
  db: Database,
  { id, favorite, recipe: input, replace }: ImportRequest
): Promise<SaveRecipeResult> {
  if (replace) {
    return updateRecipe(db, replace.id, replace.version, input, { favorite })
  }
  // It has been imported in the meantime, by someone else or in another tab.
  if (id && (await recipeExists(db, id))) return { ok: false, error: "CHANGED" }
  return {
    ok: true,
    id: await createRecipe(db, input, { favorite, ...(id && { id }) }),
  }
}

export async function recipeExists(db: Database, id: string): Promise<boolean> {
  const found = await db
    .select({ id: recipe.id })
    .from(recipe)
    .where(eq(recipe.id, id))
  return found.length > 0
}

/** Deletes a recipe and its photos. Does nothing if it is already gone. */
export async function deleteRecipe(
  db: Database,
  storage: Storage,
  id: string
): Promise<void> {
  const photoIds = await db.transaction(async (tx) => {
    await lockCatalog(tx)
    const former = await ingredientsOf(tx, id)
    const pages = await pagesOf(tx, id)
    const [deleted] = await tx
      .delete(recipe)
      .where(eq(recipe.id, id))
      .returning({ photoId: recipe.photoId })
    if (!deleted) return []
    await pruneIngredients(tx, former)
    const ids = [...(deleted.photoId ? [deleted.photoId] : []), ...pages]
    if (ids.length > 0) await tx.delete(photo).where(inArray(photo.id, ids))
    return ids
  })
  for (const photoId of photoIds) await deletePhotoFiles(storage, photoId)
}

/**
 * Marks a recipe as a favorite, or not. Keeps its version: it must not get in
 * the way of someone editing the recipe. False when the recipe is gone.
 */
export async function setFavorite(
  db: Database,
  id: string,
  favorite: boolean
): Promise<boolean> {
  const updated = await db
    .update(recipe)
    .set({ favorite })
    .where(eq(recipe.id, id))
    .returning({ id: recipe.id })
  return updated.length > 0
}

/** Appliances of the approved recipes, to suggest the same spelling. */
export async function listAppliances(
  db: Database,
  language: string
): Promise<string[]> {
  const rows = await db
    .select({ name: recipe.appliance })
    .from(recipe)
    .where(and(isNotNull(recipe.appliance), eq(recipe.status, "approved")))
    .union(
      db
        .select({ name: recipeStep.appliance })
        .from(recipeStep)
        .innerJoin(recipe, eq(recipe.id, recipeStep.recipeId))
        .where(
          and(isNotNull(recipeStep.appliance), eq(recipe.status, "approved"))
        )
    )
  return rows
    .flatMap(({ name }) => name ?? [])
    .sort(new Intl.Collator(language).compare)
}

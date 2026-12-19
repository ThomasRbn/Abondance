import { eq } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import { photo, recipe } from "@/db/schema"
import {
  deletePhotoFiles,
  type SavePhotoResult,
  savePhoto,
} from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"

class RecipeGone extends Error {}

/** Puts a photo on a recipe, or none, and returns the one it had. */
async function replacePhoto(
  tx: Transaction,
  recipeId: string,
  photoId: string | null
): Promise<string | null> {
  // Locked: of two photos sent at once, the second replaces the first.
  const [current] = await tx
    .select({ photoId: recipe.photoId })
    .from(recipe)
    .where(eq(recipe.id, recipeId))
    .for("update")
  if (!current) throw new RecipeGone()
  await tx.update(recipe).set({ photoId }).where(eq(recipe.id, recipeId))
  if (current.photoId) {
    await tx.delete(photo).where(eq(photo.id, current.photoId))
  }
  return current.photoId
}

/**
 * Stores the photo of a recipe's dish in place of the one it had. The former
 * photo stays if anything fails. Keeps the recipe's version: it must not get
 * in the way of someone editing the recipe.
 */
export async function setRecipePhoto(
  db: Database,
  storage: Storage,
  recipeId: string,
  data: Uint8Array
): Promise<SavePhotoResult | { ok: false; error: "DELETED" }> {
  let former: string | null = null
  try {
    const result = await savePhoto(
      db,
      storage,
      { kind: "dish", data },
      async (tx, id) => {
        former = await replacePhoto(tx, recipeId, id)
      }
    )
    if (result.ok && former) await deletePhotoFiles(storage, former)
    return result
  } catch (error) {
    if (error instanceof RecipeGone) return { ok: false, error: "DELETED" }
    throw error
  }
}

/** Takes the photo off a recipe. Does nothing if there is none. */
export async function removeRecipePhoto(
  db: Database,
  storage: Storage,
  recipeId: string
): Promise<void> {
  try {
    const former = await db.transaction((tx) =>
      replacePhoto(tx, recipeId, null)
    )
    if (former) await deletePhotoFiles(storage, former)
  } catch (error) {
    if (!(error instanceof RecipeGone)) throw error
  }
}

export async function recipeExists(db: Database, id: string) {
  const found = await db
    .select({ id: recipe.id })
    .from(recipe)
    .where(eq(recipe.id, id))
  return found.length > 0
}

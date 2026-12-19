import { z } from "zod"
import { plainText } from "@/lib/plain-text"
import { maxPhotoBytes } from "@/photos/sizes"
import {
  type RecipeInput,
  type RecipeSummary,
  recipeInputSchema,
  type SaveRecipeResult,
} from "./recipes.schema"

// The file recipes are exported to and imported from. It is documented in
// docs/recipe-format.md: people and other apps rely on it.

export const exportFormat = "abondance-recipes"

/** Goes up only when older versions of the app could not read the file. */
export const exportVersion = 1

const exportedRecipeSchema = recipeInputSchema.extend({
  id: z.uuid().nullable().default(null),
  favorite: z.boolean().default(false),
  photo: z
    .object({
      type: z.string().max(100),
      /** In base64, which takes 4 characters for 3 bytes. */
      data: z.string().max(Math.ceil(maxPhotoBytes / 3) * 4),
    })
    .nullable()
    .default(null),
})

export type ExportedRecipe = z.infer<typeof exportedRecipeSchema>

export type ReadExportResult =
  | {
      ok: true
      recipes: ExportedRecipe[]
      /** Titles, or numbers, of the recipes that cannot be read. */
      unreadable: string[]
    }
  | { ok: false; error: "NOT_AN_EXPORT" | "NEWER_VERSION" }

/** Reads an exported file. One bad recipe does not spoil the others. */
export function readExport(text: string): ReadExportResult {
  let content: unknown
  try {
    content = JSON.parse(text)
  } catch {
    return { ok: false, error: "NOT_AN_EXPORT" }
  }
  const file = z
    .object({
      format: z.literal(exportFormat),
      version: z.number().int().min(1),
      recipes: z.unknown(),
    })
    .safeParse(content)
  if (!file.success) return { ok: false, error: "NOT_AN_EXPORT" }
  if (file.data.version > exportVersion) {
    return { ok: false, error: "NEWER_VERSION" }
  }
  const list = z.array(z.unknown()).safeParse(file.data.recipes)
  if (!list.success) return { ok: false, error: "NOT_AN_EXPORT" }

  const recipes: ExportedRecipe[] = []
  const unreadable: string[] = []
  for (const [index, item] of list.data.entries()) {
    const recipe = exportedRecipeSchema.safeParse(item)
    if (recipe.success) {
      recipes.push(recipe.data)
    } else {
      const named = z.object({ title: z.string().min(1) }).safeParse(item)
      unreadable.push(
        named.success ? named.data.title.slice(0, 200) : `#${index + 1}`
      )
    }
  }
  return { ok: true, recipes, unreadable }
}

export type ExistingRecipe = Pick<RecipeSummary, "id" | "title" | "version">

export type ImportItem = {
  recipe: ExportedRecipe
  /** The recipe that looks like this one, if there is one. */
  existing: ExistingRecipe | null
}

/**
 * Finds the recipes that are already there: the same one, or one with the same
 * title. An existing recipe is matched once, so that two recipes of the file
 * never replace the same one.
 */
export function findDuplicates(
  recipes: ExportedRecipe[],
  existing: ExistingRecipe[]
): ImportItem[] {
  const left = new Map(existing.map((recipe) => [recipe.id, recipe]))
  const take = (recipe: ExistingRecipe | undefined) => {
    if (recipe) left.delete(recipe.id)
    return recipe ?? null
  }
  // Same recipes first: a title must not take the place of a sure match.
  const same = recipes.map(({ id }) => take(id ? left.get(id) : undefined))
  return recipes.map((recipe, index) => {
    const title = plainText(recipe.title)
    return {
      recipe,
      existing:
        same[index] ??
        take(
          [...left.values()].find((item) => plainText(item.title) === title)
        ),
    }
  })
}

/** What to do with a recipe that is already there. */
export const duplicateChoices = ["skip", "replace", "copy"] as const
export type DuplicateChoice = (typeof duplicateChoices)[number]

export type ImportRequest = {
  /** Null gives the recipe a new one. */
  id: string | null
  favorite: boolean
  recipe: RecipeInput
  /** The version that was about to be replaced, as the person saw it. */
  replace: { id: string; version: number } | null
}

export type ImportActions = {
  save: (request: ImportRequest) => Promise<SaveRecipeResult>
  /** Returns the HTTP status. */
  sendPhoto: (id: string, photo: Blob) => Promise<number>
  removePhoto: (id: string) => Promise<unknown>
}

export type ImportReport = {
  imported: number
  skipped: number
  /** Titles of the recipes that were not saved. */
  failed: string[]
  /** Titles of the recipes that were saved, but not their photo. */
  withoutPhoto: string[]
}

function photoFile({ type, data }: { type: string; data: string }): Blob {
  return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], {
    type,
  })
}

/**
 * Imports recipes one at a time, so that a large file never weighs on the
 * server. A failure does not stop the others: it is reported.
 */
export async function importRecipes(
  items: (ImportItem & { choice: DuplicateChoice })[],
  actions: ImportActions,
  onProgress: (done: number) => void
): Promise<ImportReport> {
  const report: ImportReport = {
    imported: 0,
    skipped: 0,
    failed: [],
    withoutPhoto: [],
  }
  for (const [
    index,
    { recipe: exported, existing, choice },
  ] of items.entries()) {
    const { id, favorite, photo, ...recipe } = exported
    if (existing && choice === "skip") {
      report.skipped += 1
      onProgress(index + 1)
      continue
    }
    const replace =
      existing && choice === "replace"
        ? { id: existing.id, version: existing.version }
        : null
    try {
      const saved = await actions.save({
        id: existing ? null : id,
        favorite,
        recipe,
        replace,
      })
      if (!saved.ok) throw new Error(saved.error)
      report.imported += 1
      try {
        if (photo) {
          const status = await actions.sendPhoto(saved.id, photoFile(photo))
          if (status !== 204) throw new Error(`HTTP ${status}`)
        } else if (replace) {
          await actions.removePhoto(saved.id)
        }
      } catch {
        report.withoutPhoto.push(recipe.title)
      }
    } catch {
      report.failed.push(recipe.title)
    }
    onProgress(index + 1)
  }
  return report
}

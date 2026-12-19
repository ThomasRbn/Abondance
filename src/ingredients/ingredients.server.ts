import { randomUUID } from "node:crypto"
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notExists,
  sql,
} from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import {
  ingredient,
  ingredientName,
  recipe,
  recipeIngredient,
} from "@/db/schema"
import type { Aisle } from "./aisles"
import type {
  DeleteIngredientResult,
  Ingredient,
  IngredientInput,
  IngredientSummary,
  MergeResult,
  SaveIngredientResult,
} from "./ingredients.schema"
import { ingredientKey } from "./key"

// The catalog follows one rule: a recipe line belongs to the ingredient that
// owns its name. Every change below keeps it true.

/**
 * Lets one transaction at a time change the catalog or a recipe's ingredients,
 * so that a name never ends up with two ingredients, or a line with none.
 * Take it first, before touching any row, or two transactions could deadlock.
 */
export async function lockCatalog(tx: Transaction): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('abondance.ingredients'))`
  )
}

/** Finds the ingredient that owns each name, and adds the missing ones. */
export async function resolveIngredients(
  tx: Transaction,
  names: string[]
): Promise<(name: string) => string> {
  const nameByKey = new Map<string, string>()
  for (const name of names) {
    const key = ingredientKey(name)
    if (!nameByKey.has(key)) nameByKey.set(key, name)
  }
  const ids = new Map<string, string>()
  if (nameByKey.size > 0) {
    const known = await tx
      .select({ key: ingredientName.key, id: ingredientName.ingredientId })
      .from(ingredientName)
      .where(inArray(ingredientName.key, [...nameByKey.keys()]))
    for (const { key, id } of known) ids.set(key, id)
  }
  const missing = [...nameByKey]
    .filter(([key]) => !ids.has(key))
    .map(([key, name]) => ({ key, name, ingredientId: randomUUID() }))
  if (missing.length > 0) {
    await tx
      .insert(ingredient)
      .values(missing.map(({ name, ingredientId: id }) => ({ id, name })))
    await tx.insert(ingredientName).values(missing)
    for (const { key, ingredientId } of missing) ids.set(key, ingredientId)
  }
  return (name) => {
    const id = ids.get(ingredientKey(name))
    if (!id) throw new Error("This name was not resolved")
    return id
  }
}

/**
 * Removes ingredients that no recipe uses any more and that nobody filled in:
 * typos and rows changed since. They come back by themselves if needed.
 */
export async function pruneIngredients(
  tx: Transaction,
  ids: string[]
): Promise<void> {
  if (ids.length === 0) return
  await tx
    .delete(ingredient)
    .where(
      and(
        inArray(ingredient.id, ids),
        isNull(ingredient.aisle),
        eq(ingredient.staple, false),
        isNull(ingredient.pieceGrams),
        isNull(ingredient.gramsPer100Ml),
        notExists(
          tx
            .select({ id: recipeIngredient.id })
            .from(recipeIngredient)
            .where(eq(recipeIngredient.ingredientId, ingredient.id))
        ),
        eq(
          tx.$count(
            ingredientName,
            eq(ingredientName.ingredientId, ingredient.id)
          ),
          1
        )
      )
    )
}

type Line = { id: string; name: string }

async function linkLines(tx: Transaction, lines: Line[]): Promise<void> {
  const idOf = await resolveIngredients(
    tx,
    lines.map((line) => line.name)
  )
  const byIngredient = new Map<string, string[]>()
  for (const line of lines) {
    const ingredientId = idOf(line.name)
    const group = byIngredient.get(ingredientId)
    if (group) group.push(line.id)
    else byIngredient.set(ingredientId, [line.id])
  }
  for (const [ingredientId, ids] of byIngredient) {
    await tx
      .update(recipeIngredient)
      .set({ ingredientId })
      .where(inArray(recipeIngredient.id, ids))
  }
}

/**
 * Links the lines that have no ingredient: those written by a version from
 * before the catalog. Recipes to review wait to be approved. Run at startup.
 */
export function linkUnlinkedLines(db: Database): Promise<void> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    const lines = await tx
      .select({ id: recipeIngredient.id, name: recipeIngredient.name })
      .from(recipeIngredient)
      .innerJoin(recipe, eq(recipe.id, recipeIngredient.recipeId))
      .where(
        and(
          isNull(recipeIngredient.ingredientId),
          eq(recipe.status, "approved")
        )
      )
      .orderBy(asc(recipeIngredient.recipeId), asc(recipeIngredient.position))
    await linkLines(tx, lines)
  })
}

/** The whole catalog, sorted by name as people of that language expect. */
export async function listIngredients(
  db: Database,
  language: string
): Promise<IngredientSummary[]> {
  const rows = await db
    .select({
      id: ingredient.id,
      name: ingredient.name,
      aisle: ingredient.aisle,
      names: sql<string[]>`array_agg(${ingredientName.name})`,
    })
    .from(ingredient)
    .innerJoin(ingredientName, eq(ingredientName.ingredientId, ingredient.id))
    .groupBy(ingredient.id)
  const { compare } = new Intl.Collator(language, { numeric: true })
  return rows
    .map(({ names, ...row }) => ({
      ...row,
      synonyms: names.filter((name) => name !== row.name).sort(compare),
    }))
    .sort((a, b) => compare(a.name, b.name))
}

export function readIngredient(
  db: Database,
  id: string,
  language: string
): Promise<Ingredient | null> {
  const { compare } = new Intl.Collator(language, { numeric: true })
  // One snapshot: a change by someone else never mixes two versions.
  return db.transaction(
    async (tx) => {
      const [row] = await tx
        .select({
          id: ingredient.id,
          version: ingredient.version,
          name: ingredient.name,
          aisle: ingredient.aisle,
          staple: ingredient.staple,
          pieceGrams: ingredient.pieceGrams,
          gramsPer100Ml: ingredient.gramsPer100Ml,
        })
        .from(ingredient)
        .where(eq(ingredient.id, id))
      if (!row) return null
      const names = await tx
        .select({ name: ingredientName.name })
        .from(ingredientName)
        .where(eq(ingredientName.ingredientId, id))
      const recipes = await tx
        .selectDistinct({ id: recipe.id, title: recipe.title })
        .from(recipe)
        .innerJoin(recipeIngredient, eq(recipeIngredient.recipeId, recipe.id))
        .where(eq(recipeIngredient.ingredientId, id))
      return {
        ...row,
        synonyms: names
          .map(({ name }) => name)
          .filter((name) => name !== row.name)
          .sort(compare),
        recipes: recipes.sort((a, b) => compare(a.title, b.title)),
      }
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  )
}

/** An ingredient's names by key, its main name first. */
function namesOf({ name, synonyms }: IngredientInput): Map<string, string> {
  const names = new Map([[ingredientKey(name), name]])
  for (const synonym of synonyms) {
    const key = ingredientKey(synonym)
    if (!names.has(key)) names.set(key, synonym)
  }
  return names
}

/** The first name that belongs to another ingredient than `ownId`. */
async function findTaken(
  tx: Transaction,
  names: Map<string, string>,
  ownId?: string
): Promise<SaveIngredientResult | null> {
  const owners = await tx
    .select({
      key: ingredientName.key,
      id: ingredient.id,
      owner: ingredient.name,
    })
    .from(ingredientName)
    .innerJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .where(inArray(ingredientName.key, [...names.keys()]))
  for (const [key, name] of names) {
    const taken = owners.find((row) => row.key === key && row.id !== ownId)
    if (taken)
      return { ok: false, error: "NAME_TAKEN", name, owner: taken.owner }
  }
  return null
}

function insertNames(
  tx: Transaction,
  ingredientId: string,
  names: Map<string, string>
) {
  return tx
    .insert(ingredientName)
    .values([...names].map(([key, name]) => ({ key, name, ingredientId })))
}

export function createIngredient(
  db: Database,
  input: IngredientInput
): Promise<SaveIngredientResult> {
  const { synonyms: _, ...fields } = input
  const names = namesOf(input)
  return db.transaction(async (tx): Promise<SaveIngredientResult> => {
    await lockCatalog(tx)
    const taken = await findTaken(tx, names)
    if (taken) return taken
    const id = randomUUID()
    await tx.insert(ingredient).values({ ...fields, id })
    await insertNames(tx, id, names)
    return { ok: true, id }
  })
}

/** Replaces an ingredient, unless it has changed since the given version. */
export function updateIngredient(
  db: Database,
  id: string,
  version: number,
  input: IngredientInput
): Promise<SaveIngredientResult> {
  const { synonyms: _, ...fields } = input
  const names = namesOf(input)
  return db.transaction(async (tx): Promise<SaveIngredientResult> => {
    await lockCatalog(tx)
    const [current] = await tx
      .select({ name: ingredient.name, version: ingredient.version })
      .from(ingredient)
      .where(eq(ingredient.id, id))
    if (!current) return { ok: false, error: "DELETED" }
    if (current.version !== version) return { ok: false, error: "CHANGED" }
    const taken = await findTaken(tx, names, id)
    if (taken) return taken

    const lines = await tx
      .select({ id: recipeIngredient.id, name: recipeIngredient.name })
      .from(recipeIngredient)
      .where(eq(recipeIngredient.ingredientId, id))
    // Renaming must not lose the recipes written with the former name.
    const former = ingredientKey(current.name)
    if (
      !names.has(former) &&
      lines.some((line) => ingredientKey(line.name) === former)
    ) {
      names.set(former, current.name)
    }

    await tx
      .update(ingredient)
      .set({ ...fields, version: sql`${ingredient.version} + 1` })
      .where(eq(ingredient.id, id))
    await tx.delete(ingredientName).where(eq(ingredientName.ingredientId, id))
    await insertNames(tx, id, names)
    // Lines written with a name that was taken away are their own ingredient.
    await linkLines(
      tx,
      lines.filter((line) => !names.has(ingredientKey(line.name)))
    )
    return { ok: true, id }
  })
}

/** Files an ingredient under an aisle. Does nothing if it is gone. */
export function setAisle(
  db: Database,
  id: string,
  aisle: Aisle
): Promise<void> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    await tx
      .update(ingredient)
      .set({ aisle, version: sql`${ingredient.version} + 1` })
      .where(eq(ingredient.id, id))
  })
}

/** Says whether there is usually some at home. Nothing if it is gone. */
export function setStaple(
  db: Database,
  id: string,
  staple: boolean
): Promise<void> {
  return db.transaction(async (tx) => {
    await lockCatalog(tx)
    await tx
      .update(ingredient)
      .set({ staple, version: sql`${ingredient.version} + 1` })
      .where(eq(ingredient.id, id))
  })
}

/**
 * Makes a duplicate another name of an ingredient. The ingredient keeps its
 * own details, and takes the duplicate's where it has none.
 */
export function mergeIngredients(
  db: Database,
  id: string,
  duplicateId: string
): Promise<MergeResult> {
  return db.transaction(async (tx): Promise<MergeResult> => {
    await lockCatalog(tx)
    const rows = await tx
      .select()
      .from(ingredient)
      .where(inArray(ingredient.id, [id, duplicateId]))
    const kept = rows.find((row) => row.id === id)
    const duplicate = rows.find((row) => row.id === duplicateId)
    if (!kept || !duplicate) return { ok: false, error: "DELETED" }
    if (kept === duplicate) throw new Error("Cannot merge with itself")
    await tx
      .update(ingredient)
      .set({
        aisle: kept.aisle ?? duplicate.aisle,
        staple: kept.staple || duplicate.staple,
        pieceGrams: kept.pieceGrams ?? duplicate.pieceGrams,
        gramsPer100Ml: kept.gramsPer100Ml ?? duplicate.gramsPer100Ml,
        // Saving a form opened before the merge would lose the new names.
        version: sql`${ingredient.version} + 1`,
      })
      .where(eq(ingredient.id, id))
    await tx
      .update(ingredientName)
      .set({ ingredientId: id })
      .where(eq(ingredientName.ingredientId, duplicateId))
    await tx
      .update(recipeIngredient)
      .set({ ingredientId: id })
      .where(eq(recipeIngredient.ingredientId, duplicateId))
    await tx.delete(ingredient).where(eq(ingredient.id, duplicateId))
    return { ok: true }
  })
}

/** Deletes an ingredient that no recipe uses. */
export function deleteIngredient(
  db: Database,
  id: string
): Promise<DeleteIngredientResult> {
  return db.transaction(async (tx): Promise<DeleteIngredientResult> => {
    await lockCatalog(tx)
    const [line] = await tx
      .select({ id: recipeIngredient.id })
      .from(recipeIngredient)
      .where(eq(recipeIngredient.ingredientId, id))
      .limit(1)
    if (line) return { ok: false, error: "USED" }
    await tx.delete(ingredient).where(eq(ingredient.id, id))
    return { ok: true }
  })
}

/** The ingredients a recipe uses. */
export async function ingredientsOf(
  tx: Transaction,
  recipeId: string
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: recipeIngredient.ingredientId })
    .from(recipeIngredient)
    .where(
      and(
        eq(recipeIngredient.recipeId, recipeId),
        isNotNull(recipeIngredient.ingredientId)
      )
    )
  return rows.flatMap(({ id }) => id ?? [])
}

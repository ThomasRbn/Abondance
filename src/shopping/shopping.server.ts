import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm"
import type { Database } from "@/db/client"
import {
  extraHabit,
  extraItem,
  ingredient,
  ingredientName,
  plannedMeal,
  recipe,
  recipeIngredient,
  stapleToBuy,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { Day } from "@/meals/week"
import { type Need, type ShoppingItem, shoppingList } from "./list"
import type { ExtraInput } from "./shopping.schema"

/** Meals to shop for: without a date, or from a day on. */
const isAhead = (from: Day) =>
  or(isNull(plannedMeal.date), gte(plannedMeal.date, from))

/**
 * What to buy for the meals without a date and those from a day on, and what
 * was added by hand. What the meals need is never stored, but the staples to
 * buy: the list can never disagree with the plan.
 */
export async function readShoppingList(
  db: Database,
  from: Day,
  language: string
): Promise<ShoppingItem[]> {
  const rows = await db
    .select({
      ingredientId: recipeIngredient.ingredientId,
      written: recipeIngredient.name,
      known: ingredient.name,
      aisle: ingredient.aisle,
      staple: sql<boolean>`coalesce(${ingredient.staple}, false)`,
      confirmed: sql<boolean>`${stapleToBuy.mealId} is not null`,
      quantity: recipeIngredient.quantity,
      unit: recipeIngredient.unit,
      pieceGrams: ingredient.pieceGrams,
      gramsPer100Ml: ingredient.gramsPer100Ml,
      mealId: plannedMeal.id,
      servings: plannedMeal.servings,
      recipeId: recipe.id,
      title: recipe.title,
      recipeServings: recipe.servings,
    })
    .from(plannedMeal)
    .innerJoin(recipe, eq(recipe.id, plannedMeal.recipeId))
    .innerJoin(recipeIngredient, eq(recipeIngredient.recipeId, recipe.id))
    .leftJoin(ingredient, eq(ingredient.id, recipeIngredient.ingredientId))
    .leftJoin(
      stapleToBuy,
      and(
        eq(stapleToBuy.mealId, plannedMeal.id),
        eq(stapleToBuy.ingredientId, recipeIngredient.ingredientId)
      )
    )
    .where(isAhead(from))
    // Meals without a date come last.
    .orderBy(
      asc(plannedMeal.date),
      asc(plannedMeal.createdAt),
      asc(plannedMeal.id),
      asc(recipeIngredient.position)
    )
  const needs = rows.map((row): Need => {
    const { written, known, quantity, unit, ...rest } = row
    const { mealId, recipeId, title, servings, recipeServings, ...about } = rest
    return {
      ...about,
      quantity,
      unit,
      key: row.ingredientId ?? ingredientKey(written),
      name: known ?? written,
      from: { mealId, recipeId, title, servings, recipeServings },
    }
  })
  return shoppingList([...needs, ...(await readExtras(db))], language)
}

/** What was added by hand, filed like the ingredient that has its name. */
async function readExtras(db: Database): Promise<Need[]> {
  const rows = await db
    .select({
      id: extraItem.id,
      key: extraItem.key,
      written: extraItem.name,
      quantity: extraItem.quantity,
      unit: extraItem.unit,
      ingredientId: ingredient.id,
      known: ingredient.name,
      aisle: ingredient.aisle,
      staple: sql<boolean>`coalesce(${ingredient.staple}, false)`,
      pieceGrams: ingredient.pieceGrams,
      gramsPer100Ml: ingredient.gramsPer100Ml,
    })
    .from(extraItem)
    .leftJoin(ingredientName, eq(ingredientName.key, extraItem.key))
    .leftJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .orderBy(asc(extraItem.createdAt), asc(extraItem.id))
  return rows.map(({ id, key, written, known, ...row }) => ({
    ...row,
    key: row.ingredientId ?? key,
    name: known ?? written,
    // Nobody adds a staple by hand without wanting to buy it.
    confirmed: true,
    from: { id, name: written, quantity: row.quantity, unit: row.unit },
  }))
}

/** Adds something to buy that no recipe asked for. */
export async function addExtra(
  db: Database,
  { isAgain, ...input }: ExtraInput
): Promise<void> {
  const key = ingredientKey(input.name)
  await db.transaction(async (tx) => {
    await tx.insert(extraItem).values({ ...input, key })
    if (isAgain) return
    await tx
      .insert(extraHabit)
      .values({ key, name: input.name })
      .onConflictDoUpdate({
        target: extraHabit.key,
        set: {
          name: input.name,
          times: sql`${extraHabit.times} + 1`,
          lastAddedAt: sql`now()`,
        },
      })
  })
}

export async function removeExtra(db: Database, id: string): Promise<void> {
  await db.delete(extraItem).where(eq(extraItem.id, id))
}

/** Once could be a coincidence. */
const minTimes = 2
const maxSuggestions = 6

/** The names most often added by hand, but those already on the list. */
export async function readSuggestions(
  db: Database,
  items: ShoppingItem[]
): Promise<string[]> {
  const rows = await db
    .select({
      key: extraHabit.key,
      name: extraHabit.name,
      ingredientId: ingredientName.ingredientId,
    })
    .from(extraHabit)
    .leftJoin(ingredientName, eq(ingredientName.key, extraHabit.key))
    .where(gte(extraHabit.times, minTimes))
    .orderBy(
      desc(extraHabit.times),
      desc(extraHabit.lastAddedAt),
      asc(extraHabit.key)
    )
  // A staple still to check is not bought yet: it can be suggested.
  const listed = new Set(
    items.filter(({ toCheck }) => !toCheck).map(({ key }) => key)
  )
  const names: string[] = []
  for (const { key, name, ingredientId } of rows) {
    const itemKey = ingredientId ?? key
    if (listed.has(itemKey)) continue
    // Two names of one ingredient are suggested once.
    listed.add(itemKey)
    names.push(name)
    if (names.length === maxSuggestions) break
  }
  return names
}

/** Buys a staple for the meals that need it now, or leaves it at home. */
export async function setToBuy(
  db: Database,
  ingredientId: string,
  toBuy: boolean,
  from: Day
): Promise<void> {
  if (!toBuy) {
    await db
      .delete(stapleToBuy)
      .where(eq(stapleToBuy.ingredientId, ingredientId))
    return
  }
  await db.transaction(async (tx) => {
    // Kept until the end: one could be removed in the meantime.
    const meals = await tx
      .select({ mealId: plannedMeal.id })
      .from(plannedMeal)
      .where(
        and(
          isAhead(from),
          inArray(
            plannedMeal.recipeId,
            tx
              .select({ id: recipeIngredient.recipeId })
              .from(recipeIngredient)
              .where(eq(recipeIngredient.ingredientId, ingredientId))
          )
        )
      )
      .for("key share")
    if (meals.length === 0) return
    await tx
      .insert(stapleToBuy)
      .values(meals.map(({ mealId }) => ({ mealId, ingredientId })))
      .onConflictDoNothing()
  })
}

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import {
  type CookedUse,
  ingredient,
  ingredientName,
  plannedMeal,
  recipe,
  recipeIngredient,
  stockItem,
  stockMovement,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import {
  type Amount,
  addUp,
  convert,
  type Equivalences,
} from "@/ingredients/quantities"
import {
  changeStock,
  doubt,
  giveBack,
  isInDoubt,
  takeOut,
} from "@/pantry/pantry.server"
import { scaleAmount } from "@/recipes/scale"
import { lockList, sameItem } from "@/shopping/shopping.server"
import type {
  CookMeal,
  CookRecipe,
  CookResult,
  MealToCook,
  UncookResult,
} from "./meals.schema"
import { canPlan } from "./meals.server"
import type { Day } from "./week"

type Needed = { name: string; amounts: Amount[]; equivalences: Equivalences }

/** What the recipe needs, by ingredient, as it is written. */
async function neededFor(
  tx: Transaction,
  recipeId: string
): Promise<Map<string, Needed>> {
  const rows = await tx
    .select({
      ingredientId: recipeIngredient.ingredientId,
      written: recipeIngredient.name,
      known: ingredient.name,
      quantity: recipeIngredient.quantity,
      unit: recipeIngredient.unit,
      pieceGrams: ingredient.pieceGrams,
      gramsPer100Ml: ingredient.gramsPer100Ml,
    })
    .from(recipeIngredient)
    .leftJoin(ingredient, eq(ingredient.id, recipeIngredient.ingredientId))
    .where(eq(recipeIngredient.recipeId, recipeId))
    .orderBy(asc(recipeIngredient.position))
  const needed = new Map<string, Needed>()
  for (const { quantity, unit, ...row } of rows) {
    const key = row.ingredientId ?? ingredientKey(row.written)
    const known = needed.get(key) ?? {
      name: row.known ?? row.written,
      amounts: [],
      equivalences: row,
    }
    known.amounts.push({ quantity, unit })
    needed.set(key, known)
  }
  return needed
}

/**
 * Takes what a meal used out of the pantry. Cooking it again only corrects
 * what was used: the first time is undone.
 */
export function cookMeal(
  db: Database,
  { id, servings, used }: CookMeal,
  today: Day
): Promise<CookResult> {
  const result = db.transaction(async (tx): Promise<CookResult> => {
    // The list shares the same stock between the meals.
    await lockList(tx)
    const [meal] = await tx
      .select({
        recipeId: plannedMeal.recipeId,
        date: plannedMeal.date,
        servings: plannedMeal.servings,
        cookedAt: plannedMeal.cookedAt,
        recipeServings: recipe.servings,
      })
      .from(plannedMeal)
      .innerJoin(recipe, eq(recipe.id, plannedMeal.recipeId))
      .where(eq(plannedMeal.id, id))
      .for("update", { of: plannedMeal })
    if (!meal) return { ok: false, error: "MEAL_GONE" }
    if (meal.cookedAt) {
      // Tapped twice, or by two people.
      if (!servings && !used) return { ok: true }
      if ((await putBack(tx, id)) > 0) {
        // Taking it out again would count it twice.
        throw new StockChanged()
      }
    }
    const made = servings ?? meal.servings
    const needed = await neededFor(tx, meal.recipeId)
    const uses =
      used ??
      [...needed.values()].flatMap(({ name, amounts, equivalences }) =>
        addUp(amounts, equivalences).map((amount): CookedUse => {
          const { quantity, unit } = scaleAmount(
            amount,
            meal.recipeServings,
            made
          )
          return { name, quantity: quantity ?? 0, unit }
        })
      )
    for (const use of uses) await take(tx, id, use)
    // Nobody knows how much "some" is, but the package is no longer full.
    for (const { name } of needed.values()) {
      if (!uses.some((use) => use.name === name)) await open(tx, id, name)
    }
    await tx
      .update(plannedMeal)
      .set({
        cookedAt: meal.cookedAt ?? sql`now()`,
        servings: made,
        used: uses,
        // Otherwise it would stay among those to plan.
        date: meal.date ?? today,
      })
      .where(eq(plannedMeal.id, id))
    return { ok: true }
  })
  return result.catch((error) => {
    if (error instanceof StockChanged) {
      return { ok: false, error: "STOCK_CHANGED" }
    }
    throw error
  })
}

/** Leaves everything as it was. */
class StockChanged extends Error {}

/**
 * What is at home of an ingredient, oldest first. Nothing is taken from what is
 * in doubt until someone has looked.
 */
async function packagesOf(tx: Transaction, name: string) {
  const names = await sameItem(tx, ingredientKey(name))
  const packages = await tx
    .select({
      id: stockItem.id,
      quantity: stockItem.quantity,
      unit: stockItem.unit,
      level: stockItem.level,
      location: stockItem.location,
      isUncertain: stockItem.isUncertain,
      updatedAt: stockItem.updatedAt,
    })
    .from(stockItem)
    .where(and(eq(stockItem.isFinished, false), inArray(stockItem.key, names)))
    .orderBy(asc(stockItem.createdAt), asc(stockItem.id))
  return packages.filter((item) => !isInDoubt(item))
}

/** Takes an amount from what is measured, down to nothing at worst. */
async function take(tx: Transaction, mealId: string, use: CookedUse) {
  const [known] = await tx
    .select({
      pieceGrams: ingredient.pieceGrams,
      gramsPer100Ml: ingredient.gramsPer100Ml,
    })
    .from(ingredientName)
    .innerJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .where(eq(ingredientName.key, ingredientKey(use.name)))
  const equivalences = known ?? { pieceGrams: null, gramsPer100Ml: null }
  let rest = use.quantity
  for (const home of await packagesOf(tx, use.name)) {
    const available = convert(home, use.unit, equivalences)
    if (rest <= 0) return
    if (!available || home.quantity === null) continue
    const part = Math.min(1, rest / available)
    await takeOut(tx, home.id, home.quantity * part, mealId)
    // A trace left by floating point is nothing more to take.
    rest = Math.round((rest - available * part) * 1000) / 1000
  }
  if (rest > 0) await open(tx, mealId, use.name, true)
}

/**
 * A full package that was used is opened. Without one, nobody knows whether
 * some is left of what was almost empty.
 */
async function open(
  tx: Transaction,
  mealId: string,
  name: string,
  /** What is measured was not enough, or could not be compared. */
  ranShort = false
) {
  const packages = await packagesOf(tx, name)
  const full = packages.find(({ level }) => level === "full")
  if (!full) {
    // Opened already says that nobody knows how much is left.
    if (packages.some(({ level }) => level === "opened")) return
    for (const { id, level } of packages) {
      if (level || ranShort) await doubt(tx, id, mealId)
    }
    return
  }
  const change = { type: "use", level: "opened" } as const
  await changeStock(tx, { id: full.id, change }, "cooking", mealId)
}

/** Returns how many products could not be given back what was taken. */
async function putBack(tx: Transaction, mealId: string): Promise<number> {
  const movements = await tx
    .select({ id: stockMovement.id })
    .from(stockMovement)
    .where(
      and(eq(stockMovement.mealId, mealId), isNull(stockMovement.undoneAt))
    )
    .orderBy(desc(stockMovement.id))
  let refused = 0
  for (const { id } of movements) if (!(await giveBack(tx, id))) refused++
  return refused
}

/** Puts back what a meal used. It then counts in the list again. */
export function uncookMeal(
  db: Database,
  id: string,
  /** Where it was before, when it was just cooked by mistake. */
  date?: Day | null
): Promise<UncookResult> {
  return db.transaction(async (tx) => {
    await lockList(tx)
    const [meal] = await tx
      .select({ cookedAt: plannedMeal.cookedAt })
      .from(plannedMeal)
      .where(eq(plannedMeal.id, id))
      .for("update")
    if (!meal) return { ok: false, error: "MEAL_GONE" }
    if (!meal.cookedAt) return { ok: true, isComplete: true }
    const refused = await putBack(tx, id)
    await tx
      .update(plannedMeal)
      .set({ cookedAt: null, used: null, ...(date !== undefined && { date }) })
      .where(eq(plannedMeal.id, id))
    // What was not given back no longer belongs to the meal.
    await tx
      .update(stockMovement)
      .set({ mealId: null })
      .where(eq(stockMovement.mealId, id))
    return { ok: true, isComplete: refused === 0 }
  })
}

/** The one planned for today, or else the oldest without a date. */
export async function findMealToCook(
  db: Database,
  recipeId: string,
  today: Day
): Promise<MealToCook | null> {
  const [meal] = await db
    .select({
      id: plannedMeal.id,
      date: plannedMeal.date,
      servings: plannedMeal.servings,
    })
    .from(plannedMeal)
    .where(
      and(
        eq(plannedMeal.recipeId, recipeId),
        isNull(plannedMeal.cookedAt),
        or(eq(plannedMeal.date, today), isNull(plannedMeal.date))
      )
    )
    // PostgreSQL puts those without a date last.
    .orderBy(asc(plannedMeal.date), asc(plannedMeal.createdAt))
    .limit(1)
  return meal ?? null
}

/** Cooks a recipe that nobody planned. Sent twice, it still counts once. */
export async function cookRecipe(
  db: Database,
  { id, recipeId, servings }: CookRecipe,
  today: Day
): Promise<CookResult> {
  const exists = await db.transaction(async (tx) => {
    if (!(await canPlan(tx, recipeId))) return false
    await tx
      .insert(plannedMeal)
      .values({ id, recipeId, servings, date: today })
      .onConflictDoNothing()
    return true
  })
  return exists
    ? cookMeal(db, { id, servings }, today)
    : { ok: false, error: "MEAL_GONE" }
}

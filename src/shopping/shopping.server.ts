import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm"
import type { Database } from "@/db/client"
import {
  ingredient,
  plannedMeal,
  recipe,
  recipeIngredient,
  stapleToBuy,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { Day } from "@/meals/week"
import { type ShoppingItem, shoppingList } from "./list"

/** Meals to shop for: without a date, or from a day on. */
const isAhead = (from: Day) =>
  or(isNull(plannedMeal.date), gte(plannedMeal.date, from))

/**
 * What to buy for the meals without a date and those from a day on. Nothing is
 * stored but the staples to buy: the list can never disagree with the plan.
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
  return shoppingList(
    rows.map(({ written, known, ...row }) => ({
      ...row,
      key: row.ingredientId ?? ingredientKey(written),
      name: known ?? written,
    })),
    language
  )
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

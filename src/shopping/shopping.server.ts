import { asc, eq, gte, isNull, or } from "drizzle-orm"
import type { Database } from "@/db/client"
import { ingredient, plannedMeal, recipe, recipeIngredient } from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { Day } from "@/meals/week"
import { type ShoppingItem, shoppingList } from "./list"

/**
 * What to buy for the meals without a date and those from a day on. Nothing is
 * stored: the list can never disagree with the plan.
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
    .where(or(isNull(plannedMeal.date), gte(plannedMeal.date, from)))
    // Meals without a date come last.
    .orderBy(
      asc(plannedMeal.date),
      asc(plannedMeal.createdAt),
      asc(plannedMeal.id),
      asc(recipeIngredient.position)
    )
  return shoppingList(
    rows.map(({ ingredientId, written, known, ...row }) => ({
      ...row,
      key: ingredientId ?? ingredientKey(written),
      name: known ?? written,
    })),
    language
  )
}

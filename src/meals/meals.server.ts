import { and, asc, between, eq, isNull, or, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import { plannedMeal, recipe } from "@/db/schema"
import { formatLocale } from "@/lib/regional"
import { capitalize } from "@/lib/utils"
import type { Locale } from "@/paraglide/runtime"
import { readSettings } from "@/settings/settings.server"
import type {
  AddMeal,
  MealResult,
  PlannedMeal,
  UpdateMeal,
  Week,
} from "./meals.schema"
import { addDays, type Day, dateOf, firstDayOf, weekStart } from "./week"

/** The week of a day, and the meals that have no date yet. */
export async function readWeek(
  db: Database,
  day: Day,
  language: Locale
): Promise<Week> {
  const { region } = await readSettings(db)
  const start = weekStart(day, firstDayOf(region))
  const end = addDays(start, 6)
  const locale = formatLocale(language, region)
  const dayName = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  })
  const meals: PlannedMeal[] = await db
    .select({
      id: plannedMeal.id,
      recipeId: plannedMeal.recipeId,
      date: plannedMeal.date,
      servings: plannedMeal.servings,
      isShopped: sql<boolean>`${plannedMeal.shoppedAt} is not null`,
      used: plannedMeal.used,
      title: recipe.title,
      photoId: recipe.photoId,
    })
    .from(plannedMeal)
    .innerJoin(recipe, eq(recipe.id, plannedMeal.recipeId))
    .where(or(isNull(plannedMeal.date), between(plannedMeal.date, start, end)))
    .orderBy(asc(plannedMeal.createdAt), asc(plannedMeal.id))
  return {
    day,
    name: new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    }).formatRange(dateOf(start), dateOf(end)),
    days: Array.from({ length: 14 }, (_, index) => {
      const date = addDays(start, index)
      return {
        date,
        name: capitalize(dayName.format(dateOf(date)), language),
      }
    }),
    meals,
  }
}

/** Nobody has checked the others yet. Kept until the meal is saved. */
export async function canPlan(
  tx: Transaction,
  recipeId: string
): Promise<boolean> {
  const found = await tx
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), eq(recipe.status, "approved")))
    .for("key share")
  return found.length > 0
}

export async function addMeal(
  db: Database,
  { recipeId, date, servings, isShopped }: AddMeal
): Promise<MealResult> {
  const count = servings ?? (await readSettings(db)).defaultServings
  return db.transaction(async (tx) => {
    if (!(await canPlan(tx, recipeId))) {
      return { ok: false, error: "RECIPE_GONE" }
    }
    const [row] = await tx
      .insert(plannedMeal)
      .values({
        recipeId,
        date,
        servings: count,
        shoppedAt: isShopped ? new Date() : null,
      })
      .returning({ id: plannedMeal.id })
    if (!row) throw new Error("The meal was not planned")
    return { ok: true, id: row.id }
  })
}

/** Moves a meal, replaces its recipe or changes its servings. */
export function updateMeal(
  db: Database,
  { id, ...changes }: UpdateMeal
): Promise<MealResult> {
  return db.transaction(async (tx) => {
    if (changes.recipeId && !(await canPlan(tx, changes.recipeId))) {
      return { ok: false, error: "RECIPE_GONE" }
    }
    const [row] = await tx
      .update(plannedMeal)
      // Never empty, even when nothing changes.
      .set({
        ...changes,
        // Another recipe needs other ingredients.
        ...(changes.recipeId && { shoppedAt: null }),
        updatedAt: new Date(),
      })
      .where(eq(plannedMeal.id, id))
      .returning({ id: plannedMeal.id })
    return row ? { ok: true, id } : { ok: false, error: "MEAL_GONE" }
  })
}

/** Nothing to say when someone else already did it. */
export async function removeMeal(db: Database, id: string): Promise<void> {
  await db.delete(plannedMeal).where(eq(plannedMeal.id, id))
}

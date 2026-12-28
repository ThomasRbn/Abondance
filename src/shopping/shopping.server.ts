import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import {
  cartRun,
  extraHabit,
  extraItem,
  ingredient,
  ingredientName,
  plannedMeal,
  recipe,
  recipeIngredient,
  shoppingEdit,
  stapleToBuy,
  stockItem,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { Day } from "@/meals/week"
import {
  type Edit,
  isCovered,
  leftovers,
  type Need,
  type ShoppingItem,
  type Stock,
  shoppingList,
} from "./list"
import type { CheckInput, EditInput, ExtraInput } from "./shopping.schema"

/** Meals still to eat: without a date, or from a day on. */
const isAhead = (from: Day) =>
  or(isNull(plannedMeal.date), gte(plannedMeal.date, from))

/** Those to shop for. */
const isToShop = (from: Day) =>
  and(isNull(plannedMeal.shoppedAt), isAhead(from))

/** One change at a time, so that nothing slips in while shopping is done. */
export const lockList = (tx: Transaction) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('abondance.shopping'))`)

/**
 * What to buy for the meals without a date and those from a day on, and what
 * was added by hand. What the meals need, and take from the pantry, is never
 * stored, but the staples to buy: the list can never disagree with the plan.
 */
export async function readShoppingList(
  db: Database | Transaction,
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
      isShopped: sql<boolean>`${plannedMeal.shoppedAt} is not null`,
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
    const {
      mealId,
      recipeId,
      title,
      servings,
      recipeServings,
      isShopped,
      ...about
    } = rest
    return {
      ...about,
      quantity,
      unit,
      key: row.ingredientId ?? ingredientKey(written),
      name: known ?? written,
      from: { mealId, recipeId, title, servings, recipeServings, isShopped },
    }
  })
  return shoppingList(
    [...needs, ...(await readExtras(db))],
    language,
    await readEdits(db),
    await readMeasured(db)
  )
}

/** What is measured at home. A level such as "opened" says too little. */
async function readMeasured(db: Database | Transaction): Promise<Stock[]> {
  return db
    .select({
      key: sql<string>`coalesce(${ingredientName.ingredientId}::text, ${stockItem.key})`,
      quantity: stockItem.quantity,
      unit: stockItem.unit,
    })
    .from(stockItem)
    .leftJoin(ingredientName, eq(ingredientName.key, stockItem.key))
    .where(and(eq(stockItem.isFinished, false), isNotNull(stockItem.quantity)))
}

/** The last one wins when two ingredients were merged. */
async function readEdits(db: Database | Transaction): Promise<Edit[]> {
  const rows = await db
    .select({
      key: sql<string>`coalesce(${ingredientName.ingredientId}::text, ${shoppingEdit.key})`,
      isRemoved: shoppingEdit.isRemoved,
      quantity: shoppingEdit.quantity,
      unit: shoppingEdit.unit,
      checkedFor: shoppingEdit.checkedFor,
    })
    .from(shoppingEdit)
    .leftJoin(ingredientName, eq(ingredientName.key, shoppingEdit.key))
    .orderBy(asc(shoppingEdit.updatedAt), asc(shoppingEdit.key))
  return rows
}

/** What was added by hand, filed like the ingredient that has its name. */
async function readExtras(db: Database | Transaction): Promise<Need[]> {
  const rows = await db
    .select({
      id: extraItem.id,
      key: extraItem.key,
      written: extraItem.name,
      quantity: extraItem.quantity,
      unit: extraItem.unit,
      isLeftover: extraItem.isLeftover,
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
  return rows.map(({ id, key, written, known, isLeftover, ...row }) => ({
    ...row,
    key: row.ingredientId ?? key,
    name: known ?? written,
    // Nobody adds a staple by hand without wanting to buy it.
    confirmed: true,
    from: {
      id,
      name: written,
      quantity: row.quantity,
      unit: row.unit,
      isLeftover,
    },
  }))
}

/** Adds something to buy that no recipe asked for. */
export async function addExtra(
  db: Database,
  { isAgain, ...input }: ExtraInput
): Promise<void> {
  const key = ingredientKey(input.name)
  await db.transaction(async (tx) => {
    await lockList(tx)
    await tx.insert(extraItem).values({ ...input, key })
    // Asked for again: what was changed before no longer holds.
    await tx
      .delete(shoppingEdit)
      .where(inArray(shoppingEdit.key, await sameItem(tx, key)))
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

/** Every name of the ingredient that has this one, or this one alone. */
async function sameItem(tx: Transaction, key: string): Promise<string[]> {
  const rows = await tx
    .select({ key: ingredientName.key })
    .from(ingredientName)
    .where(
      inArray(
        ingredientName.ingredientId,
        tx
          .select({ id: ingredientName.ingredientId })
          .from(ingredientName)
          .where(eq(ingredientName.key, key))
      )
    )
  return [key, ...rows.map((row) => row.key)]
}

/** Changes one item of the list, until shopping is done. */
export async function editItem(db: Database, edit: EditInput): Promise<void> {
  await db.transaction(async (tx) => {
    await lockList(tx)
    await saveEdit(tx, edit)
  })
}

/**
 * Saves what a device checked off, perhaps a while ago. What left the list in
 * the meantime is ignored: it would come back already checked the next time.
 */
export async function saveChecks(
  db: Database | Transaction,
  checks: CheckInput[],
  from: Day,
  language: string
): Promise<void> {
  if (checks.length === 0) return
  await db.transaction(async (tx) => {
    await lockList(tx)
    const listed = new Set(
      (await readShoppingList(tx, from, language))
        .filter((item) => !isCovered(item))
        .map(({ key }) => key)
    )
    for (const { name, checkedFor } of checks) {
      const key = ingredientKey(name)
      const [known] = await tx
        .select({ id: ingredientName.ingredientId })
        .from(ingredientName)
        .where(eq(ingredientName.key, key))
      if (!listed.has(known?.id ?? key)) continue
      await saveEdit(tx, {
        name,
        change:
          checkedFor === null
            ? { type: "uncheck" }
            : { type: "check", checkedFor },
      })
    }
  })
}

async function saveEdit(
  tx: Transaction,
  { name, change }: EditInput
): Promise<void> {
  const key = ingredientKey(name)
  const changes = ((): Partial<typeof shoppingEdit.$inferInsert> => {
    switch (change.type) {
      case "remove":
        return { isRemoved: true }
      case "restore":
        return { isRemoved: false }
      case "correct":
        return change.amount ?? { quantity: null, unit: null }
      case "check":
        return { checkedFor: change.checkedFor }
      case "uncheck":
        return { checkedFor: null }
    }
  })()
  const [current] = await tx
    .select()
    .from(shoppingEdit)
    .where(inArray(shoppingEdit.key, await sameItem(tx, key)))
    .orderBy(desc(shoppingEdit.updatedAt), desc(shoppingEdit.key))
    .limit(1)
  const values = { ...current, ...changes, key, updatedAt: new Date() }
  await tx
    .insert(shoppingEdit)
    .values(values)
    .onConflictDoUpdate({ target: shoppingEdit.key, set: values })
}

/**
 * Ends the shopping: its meals no longer count, and what was not checked off
 * stays to buy.
 */
export async function finishShopping(
  db: Database,
  from: Day,
  language: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockList(tx)
    // Kept until the end: the list must be that of these meals.
    const meals = await tx
      .select({ id: plannedMeal.id })
      .from(plannedMeal)
      .where(isToShop(from))
      .for("update")
    const items = await readShoppingList(tx, from, language)
    const seen = new Set(meals.map(({ id }) => id))
    // Planned since: for the next time.
    if (
      items.some(({ uses }) => uses.some(({ mealId }) => !seen.has(mealId)))
    ) {
      throw new Error("The week changed while shopping was being done")
    }
    const left = leftovers(items)
    await tx.delete(extraItem)
    await tx.delete(shoppingEdit)
    // Their reports are about this shopping, not the next one.
    await tx
      .update(cartRun)
      .set({ closedAt: sql`now()` })
      .where(isNull(cartRun.closedAt))
    if (left.length > 0) {
      await tx.insert(extraItem).values(
        left.map((item) => ({
          ...item,
          key: ingredientKey(item.name),
          isLeftover: true,
        }))
      )
    }
    if (seen.size > 0) {
      await tx
        .update(plannedMeal)
        .set({ shoppedAt: sql`now()` })
        .where(inArray(plannedMeal.id, [...seen]))
    }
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
  // What is not to buy yet can be suggested: a staple still to check, or what
  // is at home.
  const listed = new Set(
    items
      .filter((item) => !item.toCheck && !isCovered(item))
      .map(({ key }) => key)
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
          isToShop(from),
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

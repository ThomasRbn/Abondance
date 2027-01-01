import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import {
  ingredient,
  ingredientName,
  type StockState,
  stockItem,
  stockMovement,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import {
  isOld,
  type Location,
  type MovementReason,
  usualLocation,
} from "./names"
import type {
  ChangeInput,
  EntryInput,
  StockAmount,
  StockItem,
} from "./pantry.schema"
import { expiryOf } from "./use-by"

const columnsOf = (amount: StockAmount) =>
  amount.tracking === "exact"
    ? { quantity: amount.quantity, unit: amount.unit, level: null }
    : { quantity: null, unit: null, level: amount.level }

export function amountOf({
  quantity,
  unit,
  level,
}: Pick<StockState, "quantity" | "unit" | "level">): StockAmount {
  if (quantity !== null) return { tracking: "exact", quantity, unit }
  // The database wants one or the other.
  return { tracking: "approximate", level: level ?? "full" }
}

const stateColumns = {
  name: stockItem.name,
  location: stockItem.location,
  quantity: stockItem.quantity,
  unit: stockItem.unit,
  level: stockItem.level,
  isFinished: stockItem.isFinished,
  isUncertain: stockItem.isUncertain,
  useBy: stockItem.useBy,
}

/** In doubt since a meal, or because nobody said anything for too long. */
export const isInDoubt = (item: {
  isUncertain: boolean
  location: Location
  updatedAt: Date
}) => item.isUncertain || isOld(item.location, item.updatedAt)

/** What is at home, by name. */
export async function listStock(
  db: Database,
  language: string
): Promise<StockItem[]> {
  const rows = await db
    .select({
      ...stateColumns,
      id: stockItem.id,
      key: sql<string>`coalesce(${ingredientName.ingredientId}::text, ${stockItem.key})`,
      updatedAt: stockItem.updatedAt,
      createdAt: stockItem.createdAt,
      aisle: ingredient.aisle,
      ingredientName: ingredient.name,
    })
    .from(stockItem)
    .leftJoin(ingredientName, eq(ingredientName.key, stockItem.key))
    .leftJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .where(eq(stockItem.isFinished, false))
  return rows
    .map(({ id, key, name, aisle, location, ...state }) => ({
      id,
      key,
      name,
      aisle,
      location,
      amount: amountOf(state),
      isUncertain: isInDoubt({ ...state, location }),
      useBy: expiryOf({
        entered: state.useBy,
        aisle,
        names: state.ingredientName ? [name, state.ingredientName] : [name],
        location,
        level: state.level,
        addedAt: state.createdAt,
      }),
    }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, language) || a.id.localeCompare(b.id)
    )
}

/** Where it was the last time, or where such things usually go. */
export async function locationFor(
  tx: Transaction,
  key: string
): Promise<Location> {
  const [last] = await tx
    .select({ location: stockItem.location })
    .from(stockItem)
    .where(eq(stockItem.key, key))
    .orderBy(desc(stockItem.updatedAt), desc(stockItem.id))
    .limit(1)
  if (last) return last.location
  const [known] = await tx
    .select({ aisle: ingredient.aisle })
    .from(ingredientName)
    .innerJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .where(eq(ingredientName.key, key))
  return usualLocation(known?.aisle ?? null)
}

async function record(
  tx: Transaction,
  movement: typeof stockMovement.$inferInsert
): Promise<number> {
  const [row] = await tx
    .insert(stockMovement)
    .values(movement)
    .returning({ id: stockMovement.id })
  if (!row) throw new Error("The movement is missing")
  return row.id
}

/** Puts something away. Returns the movement, to undo it. */
export function addStock(
  db: Database | Transaction,
  { name, amount, location }: EntryInput,
  reason: MovementReason = "entry"
): Promise<number> {
  const key = ingredientKey(name)
  return db.transaction(async (tx) => {
    const after: StockState = {
      name,
      location: location ?? (await locationFor(tx, key)),
      ...columnsOf(amount),
      isFinished: false,
    }
    const [item] = await tx
      .insert(stockItem)
      .values({ ...after, key })
      .returning({ id: stockItem.id })
    if (!item) throw new Error("The stock item is missing")
    return record(tx, { itemId: item.id, reason, before: null, after })
  })
}

/** What an item is, kept for this change alone until it is over. */
async function lockItem(
  tx: Transaction,
  id: string
): Promise<StockState | undefined> {
  const [item] = await tx
    .select({ ...stateColumns, updatedAt: stockItem.updatedAt })
    .from(stockItem)
    .where(eq(stockItem.id, id))
    .for("update")
  if (!item) return
  const { updatedAt, ...state } = item
  // Undoing a change brings the doubt back, although the item was just written.
  return { ...state, isUncertain: isInDoubt(item) }
}

const write = (tx: Transaction, id: string, state: StockState) =>
  tx
    .update(stockItem)
    .set({
      ...state,
      isUncertain: state.isUncertain ?? false,
      useBy: state.useBy ?? null,
      key: ingredientKey(state.name),
    })
    .where(eq(stockItem.id, id))

/**
 * Uses, finishes or corrects an item. Returns the movement, to undo it, or
 * null when the item is no longer there.
 */
export function changeStock(
  db: Database | Transaction,
  { id, change }: ChangeInput,
  reason: MovementReason = change.type === "correct" || change.type === "date"
    ? "correction"
    : "use",
  mealId: string | null = null
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const before = await lockItem(tx, id)
    if (!before || before.isFinished) return null
    // Someone looked at it.
    const known = { ...before, isUncertain: false }
    const after = ((): StockState => {
      switch (change.type) {
        case "confirm":
          return known
        case "use":
          // Nobody knows how much is left in an opened package.
          return {
            ...known,
            ...columnsOf({ tracking: "approximate", level: change.level }),
          }
        case "finish":
          return { ...known, isFinished: true }
        case "date":
          return { ...known, useBy: change.useBy }
        case "correct":
          return {
            ...known,
            name: change.name,
            location: change.location,
            ...columnsOf(change.amount),
          }
      }
    })()
    await write(tx, id, after)
    return record(tx, {
      itemId: id,
      reason,
      mealId,
      before,
      after,
    })
  })
}

/** A meal used some, and nobody knows what is left. */
export async function doubt(tx: Transaction, id: string, mealId: string) {
  const before = await lockItem(tx, id)
  if (!before || before.isFinished || before.isUncertain) return
  const after = { ...before, isUncertain: true }
  await write(tx, id, after)
  await record(tx, { itemId: id, reason: "cooking", mealId, before, after })
}

/** Hides what floating point adds: 0.1 + 0.2 is 0.3. */
const round = (value: number) => Math.round(value * 1000) / 1000

/** A measured item with more or less in it. Nothing left is finished. */
const withQuantity = (state: StockState, quantity: number): StockState =>
  quantity > 0
    ? { ...state, quantity, isFinished: false }
    : { ...state, isFinished: true }

const remaining = ({ quantity, isFinished }: StockState) =>
  isFinished ? 0 : (quantity ?? 0)

/** Takes what a meal used out of a measured item, in its own unit. */
export async function takeOut(
  tx: Transaction,
  id: string,
  quantity: number,
  mealId: string
): Promise<void> {
  const before = await lockItem(tx, id)
  if (!before || before.isFinished || before.quantity === null) return
  const after = withQuantity(before, round(before.quantity - quantity))
  await write(tx, id, after)
  await record(tx, { itemId: id, reason: "cooking", mealId, before, after })
}

/**
 * Undoes what a meal took, even if other meals used the same item since then.
 * False when nobody knows any more what there was.
 */
export async function giveBack(
  tx: Transaction,
  movementId: number
): Promise<boolean> {
  if (await undoMovement(tx, movementId)) return true
  const [movement] = await tx
    .select()
    .from(stockMovement)
    .where(eq(stockMovement.id, movementId))
  if (!movement?.before) return false
  const markUndone = () =>
    tx
      .update(stockMovement)
      .set({ undoneAt: sql`now()` })
      .where(eq(stockMovement.id, movementId))
  if (movement.before.quantity === null) {
    // It was only opened, and someone said more about it since then.
    await markUndone()
    return true
  }
  const { itemId, before: then, after: taken } = movement
  const before = await lockItem(tx, itemId)
  if (!before || before.quantity === null || before.unit !== then.unit) {
    return false
  }
  const [last] = await tx
    .select({ reason: stockMovement.reason })
    .from(stockMovement)
    .where(
      and(eq(stockMovement.itemId, itemId), isNull(stockMovement.undoneAt))
    )
    .orderBy(desc(stockMovement.id))
    .limit(1)
  // Someone saw that there was none left.
  if (before.isFinished && last?.reason !== "cooking") return false
  const after = withQuantity(
    before,
    round(remaining(before) + remaining(then) - remaining(taken))
  )
  await write(tx, itemId, after)
  await record(tx, { itemId, reason: "cooking", before, after })
  await markUndone()
  return true
}

/** Undoes a movement. False when the item has changed since. */
export function undoMovement(
  db: Database | Transaction,
  movementId: number
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [movement] = await tx
      .select()
      .from(stockMovement)
      .where(eq(stockMovement.id, movementId))
    if (!movement) return false
    const { itemId, before } = movement
    if (!(await lockItem(tx, itemId))) return false
    const [last] = await tx
      .select({ id: stockMovement.id })
      .from(stockMovement)
      .where(
        and(eq(stockMovement.itemId, itemId), isNull(stockMovement.undoneAt))
      )
      .orderBy(desc(stockMovement.id))
      .limit(1)
    if (last?.id !== movementId) return false
    if (!before) {
      // It was never there.
      await tx.delete(stockItem).where(eq(stockItem.id, itemId))
      return true
    }
    await write(tx, itemId, before)
    await tx
      .update(stockMovement)
      .set({ undoneAt: sql`now()` })
      .where(eq(stockMovement.id, movementId))
    return true
  })
}

/** What people may add, to type less. */
export async function knownNames(
  db: Database,
  language: string
): Promise<string[]> {
  const rows = await db.select({ name: ingredient.name }).from(ingredient)
  return rows
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b, language))
}

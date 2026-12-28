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
import { type Location, type MovementReason, usualLocation } from "./names"
import type {
  ChangeInput,
  EntryInput,
  StockAmount,
  StockItem,
} from "./pantry.schema"

const columnsOf = (amount: StockAmount) =>
  amount.tracking === "exact"
    ? { quantity: amount.quantity, unit: amount.unit, level: null }
    : { quantity: null, unit: null, level: amount.level }

function amountOf({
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
}

/** What is at home, by name. */
export async function listStock(
  db: Database,
  language: string
): Promise<StockItem[]> {
  const rows = await db
    .select({ ...stateColumns, id: stockItem.id, aisle: ingredient.aisle })
    .from(stockItem)
    .leftJoin(ingredientName, eq(ingredientName.key, stockItem.key))
    .leftJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .where(eq(stockItem.isFinished, false))
  return rows
    .map(({ id, name, aisle, location, ...state }) => ({
      id,
      name,
      aisle,
      location,
      amount: amountOf(state),
    }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, language) || a.id.localeCompare(b.id)
    )
}

/** Where it was the last time, or where such things usually go. */
async function locationFor(tx: Transaction, key: string): Promise<Location> {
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
    .select(stateColumns)
    .from(stockItem)
    .where(eq(stockItem.id, id))
    .for("update")
  return item
}

const write = (tx: Transaction, id: string, state: StockState) =>
  tx
    .update(stockItem)
    .set({ ...state, key: ingredientKey(state.name) })
    .where(eq(stockItem.id, id))

/**
 * Uses, finishes or corrects an item. Returns the movement, to undo it, or
 * null when the item is no longer there.
 */
export function changeStock(
  db: Database | Transaction,
  { id, change }: ChangeInput,
  reason: MovementReason = change.type === "correct" ? "correction" : "use"
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const before = await lockItem(tx, id)
    if (!before || before.isFinished) return null
    const after = ((): StockState => {
      switch (change.type) {
        case "use":
          // Nobody knows how much is left in an opened package.
          return {
            ...before,
            ...columnsOf({ tracking: "approximate", level: change.level }),
          }
        case "finish":
          return { ...before, isFinished: true }
        case "correct":
          return {
            ...before,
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
      before,
      after,
    })
  })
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

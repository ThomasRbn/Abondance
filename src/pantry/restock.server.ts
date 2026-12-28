import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import type { Database } from "@/db/client"
import {
  ingredient,
  ingredientName,
  purchase,
  restock,
  stockItem,
  stockMovement,
} from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import { isCovered, type ShoppingItem } from "@/shopping/list"
import { addExtra, lockList, sameItem } from "@/shopping/shopping.server"
import type { Restock, RestockAnswer, RestockInput } from "./pantry.schema"
import { isBelow } from "./restock"

/** The products to buy again, by name. */
export async function listRestock(
  db: Database,
  language: string
): Promise<Restock[]> {
  const rows = await db
    .select({
      key: sql<string>`coalesce(${ingredientName.ingredientId}::text, ${restock.key})`,
      name: restock.name,
      quantity: restock.quantity,
      unit: restock.unit,
    })
    .from(restock)
    .leftJoin(ingredientName, eq(ingredientName.key, restock.key))
  return rows.sort(
    (a, b) =>
      a.name.localeCompare(b.name, language) || a.key.localeCompare(b.key)
  )
}

/** Chooses when to buy a product again, or stops. */
export async function setRestock(
  db: Database,
  { name, rule }: RestockInput
): Promise<void> {
  const key = ingredientKey(name)
  await db.transaction(async (tx) => {
    await lockList(tx)
    // One for all the names of an ingredient.
    const [old] = await tx
      .delete(restock)
      .where(inArray(restock.key, await sameItem(tx, key)))
      .returning()
    if (!rule) return
    // Saved again as it was, it has been answered all the same.
    const isSame = old?.quantity === rule.quantity && old.unit === rule.unit
    const settledAt = isSame ? old.settledAt : null
    await tx.insert(restock).values({ key, name, ...rule, settledAt })
  })
}

/**
 * What is running out and nobody answered about. An answer holds until the
 * product is put away again, and what is on the list needs no suggestion.
 */
export async function readRestock(
  db: Database,
  items: ShoppingItem[]
): Promise<string[]> {
  const rules = await db
    .select({
      key: restock.key,
      name: restock.name,
      quantity: restock.quantity,
      unit: restock.unit,
      settledAt: restock.settledAt,
      ingredientId: ingredientName.ingredientId,
      pieceGrams: ingredient.pieceGrams,
      gramsPer100Ml: ingredient.gramsPer100Ml,
    })
    .from(restock)
    .leftJoin(ingredientName, eq(ingredientName.key, restock.key))
    .leftJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
    .orderBy(restock.name, restock.key)
  const wanted = new Set(
    items.filter((item) => !isCovered(item)).map(({ key }) => key)
  )
  // Bought already, and still to put away.
  const waiting = (
    await db
      .select({ name: purchase.name })
      .from(purchase)
      .where(isNull(purchase.settledAt))
  ).map(({ name }) => ingredientKey(name))
  const names: string[] = []
  for (const { key, name, settledAt, ingredientId, ...rule } of rules) {
    if (wanted.has(ingredientId ?? key)) continue
    // Two names of one ingredient are suggested once.
    wanted.add(ingredientId ?? key)
    const keys = await sameItem(db, key)
    if (waiting.some((bought) => keys.includes(bought))) continue
    if (settledAt) {
      const [entry] = await db
        .select({ id: stockMovement.id })
        .from(stockMovement)
        .innerJoin(stockItem, eq(stockItem.id, stockMovement.itemId))
        .where(
          and(
            inArray(stockItem.key, keys),
            isNull(stockMovement.before),
            gt(stockMovement.createdAt, settledAt)
          )
        )
        .limit(1)
      if (!entry) continue
    }
    const packages = await db
      .select({
        quantity: stockItem.quantity,
        unit: stockItem.unit,
        level: stockItem.level,
      })
      .from(stockItem)
      .where(and(eq(stockItem.isFinished, false), inArray(stockItem.key, keys)))
    if (isBelow(rule, packages, rule)) names.push(name)
  }
  return names
}

/** Adds a suggestion to the list, or not: it is not made again either way. */
export async function answerRestock(
  db: Database,
  { name, buy }: RestockAnswer
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockList(tx)
    const settled = await tx
      .update(restock)
      .set({ settledAt: sql`clock_timestamp()` })
      .where(inArray(restock.key, await sameItem(tx, ingredientKey(name))))
      .returning({ key: restock.key })
    if (!buy || settled.length === 0) return
    await addExtra(tx, { name, quantity: null, unit: null, isAgain: true })
  })
}

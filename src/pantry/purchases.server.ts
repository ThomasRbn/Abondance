import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { isBought } from "@/cart/names"
import { boughtAmount } from "@/cart/size"
import type { Database, Transaction } from "@/db/client"
import { cartLine, cartRun, extraItem, purchase } from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { ShoppingItem } from "@/shopping/list"
import type { Purchase, PutAwayInput } from "./pantry.schema"
import { addStock, amountOf, locationFor } from "./pantry.server"

/**
 * Keeps what was bought until someone puts it away, perhaps days later when
 * the order is picked up. An online cart says which product it was.
 */
export async function recordPurchases(
  tx: Transaction,
  items: ShoppingItem[]
): Promise<void> {
  const bought = items.filter((item) => item.isChecked && !item.isRemoved)
  if (bought.length === 0) return
  const lines = await tx
    .select({
      name: cartLine.name,
      status: cartLine.status,
      product: cartLine.product,
      size: cartLine.size,
      count: cartLine.count,
    })
    .from(cartLine)
    .innerJoin(cartRun, eq(cartRun.id, cartLine.runId))
    .where(isNull(cartRun.closedAt))
    // The last cart wins.
    .orderBy(asc(cartRun.createdAt), asc(cartRun.id))
  const inCart = new Map(
    lines
      .filter(({ status }) => isBought(status))
      .map((line) => [ingredientKey(line.name), line])
  )
  await tx.insert(purchase).values(
    bought.map(({ name, amounts, vague }) => {
      const line = inCart.get(ingredientKey(name))
      const [needed, ...others] = amounts
      const amount =
        boughtAmount(line?.size ?? null, line?.count ?? null) ??
        // "200 g + 2", or "at least 200 g", is not a quantity to put away.
        (others.length === 0 && !vague ? needed : null)
      return {
        name,
        product: line?.product ?? null,
        amounts,
        vague,
        quantity: amount?.quantity ?? null,
        unit: amount?.unit ?? null,
      }
    })
  )
}

/** What was bought and is still to put away, oldest shopping first. */
export function listPurchases(db: Database): Promise<Purchase[]> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: purchase.id,
        name: purchase.name,
        product: purchase.product,
        quantity: purchase.quantity,
        unit: purchase.unit,
      })
      .from(purchase)
      .where(isNull(purchase.settledAt))
      .orderBy(asc(purchase.createdAt), asc(purchase.name), asc(purchase.id))
    const purchases: Purchase[] = []
    for (const { quantity, unit, ...row } of rows) {
      purchases.push({
        ...row,
        amount: amountOf({ quantity, unit, level: null }),
        location: await locationFor(tx, ingredientKey(row.name)),
      })
    }
    return purchases
  })
}

export const countPurchases = (db: Database) =>
  db.$count(purchase, isNull(purchase.settledAt))

/**
 * Puts purchases away, or says that they never came: they are to buy again.
 * Each counts once, whoever confirms it and how many times.
 */
export function putAway(db: Database, inputs: PutAwayInput): Promise<number> {
  return db.transaction(async (tx) => {
    const wanted = new Map(inputs.map((input) => [input.id, input]))
    const rows = await tx
      .select()
      .from(purchase)
      .where(
        and(
          inArray(purchase.id, [...wanted.keys()]),
          isNull(purchase.settledAt)
        )
      )
      // In one order, so that two people never wait for each other.
      .orderBy(asc(purchase.id))
      .for("update")
    for (const { id, name, amounts, vague } of rows) {
      const input = wanted.get(id)
      if (input?.outcome === "keep") {
        const { amount, location } = input
        await addStock(tx, { name, amount, location }, "shopping")
      }
      if (input?.outcome === "missing") {
        const key = ingredientKey(name)
        const left = [
          ...amounts,
          ...(vague || amounts.length === 0
            ? [{ quantity: null, unit: null }]
            : []),
        ]
        await tx
          .insert(extraItem)
          .values(
            left.map((need) => ({ ...need, name, key, isLeftover: true }))
          )
      }
    }
    if (rows.length > 0) {
      await tx
        .update(purchase)
        .set({ settledAt: sql`now()` })
        .where(
          inArray(
            purchase.id,
            rows.map(({ id }) => id)
          )
        )
    }
    return rows.length
  })
}

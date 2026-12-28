import { and, asc, desc, eq, isNull } from "drizzle-orm"
import type { Database } from "@/db/client"
import { cartLine, cartRun, settings, store } from "@/db/schema"
import type { Day } from "@/meals/week"
import { amountKey, toBuy } from "@/shopping/list"
import {
  lockList,
  readShoppingList,
  saveChecks,
} from "@/shopping/shopping.server"
import type { CartRun, ReportInput } from "./cart.schema"
import { isBought } from "./names"

/** The last cart of the shopping that is going on. */
export async function readCartRun(db: Database): Promise<CartRun | null> {
  const [run] = await db
    .select({
      id: cartRun.id,
      doneAt: cartRun.doneAt,
      store: { retailer: store.retailer, url: store.url },
    })
    .from(cartRun)
    .innerJoin(store, eq(store.id, cartRun.storeId))
    .where(isNull(cartRun.closedAt))
    .orderBy(desc(cartRun.createdAt), desc(cartRun.id))
    .limit(1)
  if (!run) return null
  const lines = await db
    .select()
    .from(cartLine)
    .where(eq(cartLine.runId, run.id))
    .orderBy(asc(cartLine.position))
  return {
    id: run.id,
    store: run.store,
    isDone: run.doneAt !== null,
    lines: lines.map(({ runId, ...line }) => line),
  }
}

/**
 * Keeps what there is to buy now, for an AI agent to find: its report comes
 * later, when the list may have changed. False: no store, or nothing to buy.
 */
export async function startCartRun(
  db: Database,
  from: Day,
  language: string
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockList(tx)
    const [chosen] = await tx
      .select({ storeId: settings.storeId })
      .from(settings)
    const items = toBuy(await readShoppingList(tx, from, language))
    if (!chosen?.storeId || items.length === 0) return false
    // One without a report was given up.
    await tx.delete(cartRun).where(isNull(cartRun.doneAt))
    const [run] = await tx
      .insert(cartRun)
      .values({ storeId: chosen.storeId, mode: "universal" })
      .returning({ id: cartRun.id })
    if (!run) throw new Error("The cart run is missing")
    await tx.insert(cartLine).values(
      items.map(({ name, amounts, vague }, index) => ({
        runId: run.id,
        position: index + 1,
        name,
        amounts,
        vague,
      }))
    )
    return true
  })
}

/**
 * Saves what is in the cart, and checks it off the list. False when another
 * cart was started, or shopping was done, in the meantime.
 */
export async function saveReport(
  db: Database,
  { runId, lines }: ReportInput,
  from: Day,
  language: string
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Before the run: whoever ends the shopping does it in this order too.
    await lockList(tx)
    const [run] = await tx
      .select({ id: cartRun.id })
      .from(cartRun)
      .where(and(eq(cartRun.id, runId), isNull(cartRun.closedAt)))
      .for("update")
    if (!run) return false
    const known = await tx
      .select()
      .from(cartLine)
      .where(eq(cartLine.runId, runId))
    const inputs = new Map(lines.map((line) => [line.position, line]))
    if (
      lines.length !== known.length ||
      !known.every(({ position }) => inputs.has(position))
    ) {
      throw new Error("The report is not about the items of this cart")
    }
    const checks: Parameters<typeof saveChecks>[1] = []
    for (const before of known) {
      const line = inputs.get(before.position)
      if (!line) continue
      const { position, ...values } = line
      await tx
        .update(cartLine)
        .set(values)
        .where(and(eq(cartLine.runId, runId), eq(cartLine.position, position)))
      // What someone checked off by hand stays checked.
      if (isBought(line.status) || isBought(before.status)) {
        checks.push({
          name: before.name,
          checkedFor: isBought(line.status) ? amountKey(before) : null,
        })
      }
    }
    await saveChecks(tx, checks, from, language)
    await tx
      .update(cartRun)
      .set({ doneAt: new Date() })
      .where(eq(cartRun.id, runId))
    return true
  })
}

import { eq, sql } from "drizzle-orm"
import type { Database } from "@/db/client"
import { barcode, ingredient, ingredientName } from "@/db/schema"
import { ingredientKey } from "@/ingredients/key"
import type { Amount } from "@/ingredients/quantities"
import type { Locale } from "@/paraglide/runtime"
import { isStoreCode } from "./barcode"
import { findProduct } from "./open-food-facts.server"
import type { LinkInput, ScanResult, StockAmount } from "./pantry.schema"
import { addStock, undoMovement } from "./pantry.server"

type Known = Amount & { name: string }

const stockOf = ({ quantity, unit }: Amount): StockAmount =>
  quantity === null
    ? { tracking: "approximate", level: "full" }
    : { tracking: "exact", quantity, unit }

/**
 * Puts one scanned product away. A code is only looked for elsewhere the first
 * time: from then on, the household knows it.
 */
export async function scanBarcode(
  db: Database,
  code: string,
  language: Locale,
  find: typeof findProduct = findProduct
): Promise<ScanResult> {
  if (isStoreCode(code)) return { status: "unknown", reason: "store" }
  let known = await readBarcode(db, code)
  if (!known) {
    const lookup = await find(code, language)
    if (lookup.status !== "found") {
      return { status: "unknown", reason: lookup.status }
    }
    const { name, brand, amount, kinds } = lookup.product
    await db
      .insert(barcode)
      .values({
        code,
        name: (await ingredientAmong(db, kinds)) ?? name,
        product: name,
        brand,
        quantity: amount?.quantity ?? null,
        unit: amount?.unit ?? null,
        source: "open_food_facts",
      })
      // Someone linked it, or scanned it too, in the meantime.
      .onConflictDoNothing()
    known = await readBarcode(db, code)
    if (!known) throw new Error("The barcode is missing")
  }
  return add(db, known)
}

async function add(
  db: Parameters<typeof addStock>[0],
  { name, ...amount }: Known
): Promise<ScanResult> {
  const stock = stockOf(amount)
  const entry = { name, amount: stock, location: null }
  const movement = await addStock(db, entry, "scan")
  return { status: "added", name, amount: stock, movement }
}

async function readBarcode(
  db: Database,
  code: string
): Promise<Known | undefined> {
  const [known] = await db
    .select({
      name: barcode.name,
      quantity: barcode.quantity,
      unit: barcode.unit,
    })
    .from(barcode)
    .where(eq(barcode.code, code))
  return known
}

/** The first that the catalog knows, by its exact name or a synonym. */
async function ingredientAmong(
  db: Database,
  names: string[]
): Promise<string | null> {
  for (const name of names) {
    const [known] = await db
      .select({ name: ingredient.name })
      .from(ingredientName)
      .innerJoin(ingredient, eq(ingredient.id, ingredientName.ingredientId))
      .where(eq(ingredientName.key, ingredientKey(name)))
    if (known) return known.name
  }
  return null
}

/**
 * Says what a code is, once and for all, and puts it away as such. Null when
 * what the scan had put away has changed since: only the code is corrected.
 */
export function linkBarcode(
  db: Database,
  { code, movement, ...known }: LinkInput
): Promise<ScanResult | null> {
  return db.transaction(async (tx) => {
    // The next package has another weight, or another price.
    if (!isStoreCode(code)) {
      await tx
        .insert(barcode)
        .values({ code, ...known, source: "manual" })
        // What the product is stays: only its name here changes.
        .onConflictDoUpdate({
          target: barcode.code,
          set: { ...known, updatedAt: sql`now()` },
        })
    }
    if (movement !== null && !(await undoMovement(tx, movement))) return null
    return add(tx, known)
  })
}

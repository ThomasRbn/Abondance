import { eq } from "drizzle-orm"
import type { Database } from "@/db/client"
import { settings, store } from "@/db/schema"
import { readSettings } from "@/settings/settings.server"
import { type StoreSettings, storeSettingsSchema } from "./store.schema"

export async function readStoreSettings(db: Database): Promise<StoreSettings> {
  // Creates the row the first time.
  await readSettings(db)
  const [row] = await db
    .select({
      store: { retailer: store.retailer, url: store.url },
      priorities: settings.priorities,
      tolerance: settings.tolerance,
      allowLarger: settings.allowLarger,
    })
    .from(settings)
    .leftJoin(store, eq(store.id, settings.storeId))
  return storeSettingsSchema.parse(row)
}

export async function writeStoreSettings(
  db: Database,
  { store: chosen, ...preferences }: StoreSettings
): Promise<void> {
  await db.transaction(async (tx) => {
    let storeId: string | null = null
    if (chosen) {
      // A store used before is found again, with what is known about it.
      const [row] = await tx
        .insert(store)
        .values(chosen)
        .onConflictDoUpdate({
          target: store.url,
          set: { retailer: chosen.retailer },
        })
        .returning({ id: store.id })
      if (!row) throw new Error("The store is missing")
      storeId = row.id
    }
    const values = { ...preferences, storeId }
    await tx
      .insert(settings)
      .values(values)
      .onConflictDoUpdate({ target: settings.id, set: values })
  })
}

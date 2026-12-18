import type { Database } from "@/db/client"
import { settings } from "@/db/schema"
import type { RegionalSettings } from "@/lib/regional"

const columns = {
  defaultServings: settings.defaultServings,
  currency: settings.currency,
  region: settings.region,
}

export type HouseholdSettings = {
  defaultServings: number
  currency: string
  region: string
}

/** Reads the household settings, creating them with their defaults first. */
export async function readSettings(db: Database): Promise<HouseholdSettings> {
  await db.insert(settings).values({}).onConflictDoNothing()
  const [row] = await db.select(columns).from(settings)
  if (!row) throw new Error("The settings row is missing")
  return row
}

export async function writeRegionalSettings(
  db: Database,
  values: RegionalSettings
): Promise<HouseholdSettings> {
  const [row] = await db
    .insert(settings)
    .values(values)
    .onConflictDoUpdate({ target: settings.id, set: values })
    .returning(columns)
  if (!row) throw new Error("The settings row is missing")
  return row
}

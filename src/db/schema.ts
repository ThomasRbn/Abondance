import { sql } from "drizzle-orm"
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/** Household settings. An installation serves one household, so this table holds a single row. */
export const settings = pgTable(
  "settings",
  {
    id: integer().primaryKey().default(1),
    defaultServings: integer().notNull().default(2),
    /** ISO 4217 code. */
    currency: text().notNull().default("EUR"),
    /** ISO 3166-1 alpha-2 code. Sets date order and number style. */
    region: text().notNull().default("FR"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("settings_single_row", sql`${table.id} = 1`),
    check(
      "settings_default_servings_range",
      sql`${table.defaultServings} between 1 and 50`
    ),
    check("settings_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("settings_region_format", sql`${table.region} ~ '^[A-Z]{2}$'`),
  ]
)

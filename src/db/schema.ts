import { sql } from "drizzle-orm"
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/** Household settings. An installation serves one household, so this table holds a single row. */
export const settings = pgTable(
  "settings",
  {
    id: integer().primaryKey().default(1),
    defaultServings: integer().notNull().default(2),
    currency: text().notNull().default("EUR"),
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
  ]
)

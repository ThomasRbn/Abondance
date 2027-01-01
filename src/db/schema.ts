import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"
import { aiTasks } from "../ai/names"
import { cartModes, lineStatuses } from "../cart/names"
import { aisles } from "../ingredients/aisles"
import type { Amount } from "../ingredients/quantities"
import {
  barcodeSources,
  type Level,
  type Location,
  levels,
  locations,
  movementReasons,
  stockAnswers,
} from "../pantry/names"
import { photoKinds } from "../photos/sizes"
import {
  type ImportError,
  importStatuses,
  type Reading,
} from "../recipes/import-status"
import { recipeStatuses } from "../recipes/status"
import { type Unit, units } from "../recipes/units"
import { priorities } from "../store/names"

/** An online store, kept once used: what it sells is linked to it. */
export const store = pgTable(
  "store",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** As the household calls it: any retailer will do. */
    retailer: text().notNull(),
    url: text().notNull().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("store_retailer_not_blank", sql`btrim(${table.retailer}) <> ''`),
  ]
)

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
    /** Null: no online shopping. */
    storeId: uuid().references(() => store.id, { onDelete: "set null" }),
    /** What matters when choosing a product, the most important first. */
    priorities: text({ enum: priorities })
      .array()
      .notNull()
      .default([...priorities]),
    /** How much less than needed is still enough, in percent. */
    tolerance: integer().notNull().default(20),
    /** Whether to take more than needed when it costs less and keeps. */
    allowLarger: boolean().notNull().default(true),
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
    check(
      "settings_priorities_once_each",
      sql`cardinality(${table.priorities}) = 3 and ${table.priorities} @> '{price,brand,organic}'`
    ),
    check("settings_tolerance_range", sql`${table.tolerance} between 0 and 50`),
    check("settings_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("settings_region_format", sql`${table.region} ~ '^[A-Z]{2}$'`),
  ]
)

/** Household member accounts (Better Auth + username plugin + preferred language). */
export const user = pgTable(
  "user",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text(),
    username: text().notNull().unique(),
    displayUsername: text("display_username"),
    /** Preferred interface language (e.g. "fr", "en"), or null to follow the browser. */
    language: text(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "user_language_format",
      sql`${table.language} is null or ${table.language} ~ '^[a-z]{2}$'`
    ),
  ]
)

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)]
)

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text(),
    password: text(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("account_user_id_idx").on(table.userId)]
)

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)]
)

export const recipe = pgTable(
  "recipe",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    servings: integer().notNull(),
    /** Total time, in minutes. */
    duration: integer(),
    appliance: text(),
    /** Where it comes from: a link, a book, a person. */
    source: text(),
    /** What the household changed or liked. */
    notes: text(),
    /** For the whole household. */
    favorite: boolean().notNull().default(false),
    /** Only an approved recipe can be planned, exported or fill the catalog. */
    status: text({ enum: recipeStatuses }).notNull().default("approved"),
    /** What the AI that read it was not sure of. */
    toCheck: text().array().notNull().default([]),
    /** The dish. Its files are deleted with it: see recipe-photo.server.ts. */
    photoId: uuid().references(() => photo.id, { onDelete: "set null" }),
    /** Goes up with each change, so that nobody overwrites someone else's. */
    version: integer().notNull().default(1),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique("recipe_photo").on(table.photoId),
    check("recipe_title_not_blank", sql`btrim(${table.title}) <> ''`),
    check("recipe_servings_positive", sql`${table.servings} > 0`),
    check("recipe_duration_positive", sql`${table.duration} > 0`),
  ]
)

/** An ingredient the household cooks with, whatever recipes call it. */
export const ingredient = pgTable(
  "ingredient",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    /** Null until someone files it. */
    aisle: text({ enum: aisles }),
    /** Usually at home, such as salt: only bought when someone says so. */
    staple: boolean().notNull().default(false),
    /** What one piece weighs, in grams. */
    pieceGrams: numeric({ precision: 9, scale: 3, mode: "number" }),
    /** What 100 ml weigh, in grams. */
    gramsPer100Ml: numeric("grams_per_100_ml", {
      precision: 9,
      scale: 3,
      mode: "number",
    }),
    /** Goes up with each change, so that nobody overwrites someone else's. */
    version: integer().notNull().default(1),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("ingredient_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("ingredient_piece_grams_positive", sql`${table.pieceGrams} > 0`),
    check(
      "ingredient_grams_per_100_ml_positive",
      sql`${table.gramsPer100Ml} > 0`
    ),
  ]
)

/** Every name of an ingredient: its main one and its synonyms. */
export const ingredientName = pgTable(
  "ingredient_name",
  {
    /** The name without its case or plural: one ingredient at most owns it. */
    key: text().primaryKey(),
    name: text().notNull(),
    ingredientId: uuid()
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
  },
  (table) => [index("ingredient_name_ingredient").on(table.ingredientId)]
)

/** An ingredient as written in a recipe, linked to the catalog by its name. */
export const recipeIngredient = pgTable(
  "recipe_ingredient",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    name: text().notNull(),
    /**
     * Null until the recipe is approved: a misread name must not reach the
     * catalog. Also for a line from before the catalog: linked at startup.
     */
    ingredientId: uuid().references(() => ingredient.id),
    /** Null when the recipe does not say how much. */
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    /** Null when counting: "3 eggs". */
    unit: text({ enum: units }),
  },
  (table) => [
    unique("recipe_ingredient_position").on(table.recipeId, table.position),
    index("recipe_ingredient_ingredient").on(table.ingredientId),
    check("recipe_ingredient_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("recipe_ingredient_quantity_positive", sql`${table.quantity} > 0`),
  ]
)

/** The pages a recipe was read on, in order. */
export const recipePage = pgTable(
  "recipe_page",
  {
    /** Its files are deleted with the recipe: see recipes.server.ts. */
    photoId: uuid()
      .primaryKey()
      .references(() => photo.id, { onDelete: "cascade" }),
    recipeId: uuid()
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    position: integer().notNull(),
  },
  (table) => [unique("recipe_page_position").on(table.recipeId, table.position)]
)

/** Pages sent to be read by an AI, one import at a time. */
export const recipeImport = pgTable("recipe_import", {
  id: uuid().primaryKey().defaultRandom(),
  status: text({ enum: importStatuses }).notNull().default("waiting"),
  /** Of the person who sent the pages, for what the app writes in the recipe. */
  language: text().notNull(),
  /** Why it failed, or why it is paused. */
  error: text().$type<ImportError>(),
  /** When a limit or an outage has paused it. */
  retryAt: timestamp({ withTimezone: true }),
  /** Goes up each time it is started, to tell one reading from the next. */
  attempts: integer().notNull().default(0),
  /** Once read. */
  recipeId: uuid().references(() => recipe.id, { onDelete: "cascade" }),
  /**
   * The recipe whose pages are read again. It has no pages of its own, and
   * changes nothing: someone compares the two readings.
   */
  rereadOf: uuid()
    .unique()
    .references(() => recipe.id, { onDelete: "cascade" }),
  /** The only model to ask, for a second reading. */
  model: text(),
  /** What a second reading found. */
  reading: jsonb().$type<Reading>(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** The pages of an import, in order, until they go to its recipe. */
export const importPage = pgTable(
  "import_page",
  {
    /** Its files are deleted with the import: see imports.server.ts. */
    photoId: uuid()
      .primaryKey()
      .references(() => photo.id, { onDelete: "cascade" }),
    importId: uuid()
      .notNull()
      .references(() => recipeImport.id, { onDelete: "cascade" }),
    position: integer().notNull(),
  },
  (table) => [unique("import_page_position").on(table.importId, table.position)]
)

/** A step, with optional settings for the appliance it uses. */
export const recipeStep = pgTable(
  "recipe_step",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    text: text().notNull(),
    /** Only when it differs from the recipe's. */
    appliance: text(),
    /** In degrees Celsius. */
    temperature: integer(),
    /** Text, because appliances have speeds such as "Turbo" or "3-4". */
    speed: text(),
    /** In seconds. */
    duration: integer(),
    program: text(),
  },
  (table) => [
    unique("recipe_step_position").on(table.recipeId, table.position),
    check("recipe_step_text_not_blank", sql`btrim(${table.text}) <> ''`),
    check("recipe_step_duration_positive", sql`${table.duration} > 0`),
  ]
)

/** What a meal used of an ingredient. Zero when it did without. */
export type CookedUse = { name: string; quantity: number; unit: Unit | null }

/** A recipe that the household intends to cook. */
export const plannedMeal = pgTable(
  "planned_meal",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    /** Null until someone picks a day. */
    date: date({ mode: "string" }),
    /** For how many people, whatever the recipe says. */
    servings: integer().notNull(),
    /** When its shopping was done: it no longer counts in the list. */
    shoppedAt: timestamp({ withTimezone: true }),
    /** When it was taken out of the pantry: it no longer needs anything. */
    cookedAt: timestamp({ withTimezone: true }),
    /** What it used, as calculated or corrected. Null until it is cooked. */
    used: jsonb().$type<CookedUse[]>(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("planned_meal_date").on(table.date),
    index("planned_meal_recipe").on(table.recipeId),
    check("planned_meal_servings_positive", sql`${table.servings} > 0`),
  ]
)

/**
 * A staple that someone said to buy, for the meals that needed it then. Once
 * they are past, the question comes back by itself.
 */
export const stapleToBuy = pgTable(
  "staple_to_buy",
  {
    mealId: uuid()
      .notNull()
      .references(() => plannedMeal.id, { onDelete: "cascade" }),
    ingredientId: uuid()
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.mealId, table.ingredientId] }),
    index("staple_to_buy_ingredient").on(table.ingredientId),
  ]
)

/**
 * Something to buy that no recipe asked for, food or not. Its name finds its
 * ingredient when the list is read, so the catalog can change freely.
 */
export const extraItem = pgTable(
  "extra_item",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** See ingredients/key.ts. */
    key: text().notNull(),
    name: text().notNull(),
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    /** Not found the last time, rather than added by hand. */
    isLeftover: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("extra_item_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("extra_item_quantity_positive", sql`${table.quantity} > 0`),
  ]
)

/**
 * What someone changed in the list, until shopping is done. Found by name,
 * like the extra items: the list itself is never stored.
 */
export const shoppingEdit = pgTable(
  "shopping_edit",
  {
    key: text().primaryKey(),
    isRemoved: boolean().notNull().default(false),
    /** What to buy instead of what was calculated. */
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    /** The amounts it was checked off for: more to buy unchecks it. */
    checkedFor: text(),
    /** What someone found at home. */
    answer: text({ enum: stockAnswers }),
    /** What the meals needed then: another need asks again. */
    answeredFor: text(),
    /** What the answer changed in the pantry, to undo it. */
    movements: integer().array().notNull().default([]),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("shopping_edit_quantity_positive", sql`${table.quantity} > 0`),
    check(
      "shopping_edit_answer_with_need",
      sql`num_nonnulls(${table.answer}, ${table.answeredFor}) in (0, 2)`
    ),
  ]
)

/** One attempt to fill an online cart with what is on the list. */
export const cartRun = pgTable("cart_run", {
  id: uuid().primaryKey().defaultRandom(),
  storeId: uuid()
    .notNull()
    .references(() => store.id),
  mode: text({ enum: cartModes }).notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  /** When its report was last saved. */
  doneAt: timestamp({ withTimezone: true }),
  /** When its shopping was done: the list is now about something else. */
  closedAt: timestamp({ withTimezone: true }),
})

/** An item to find, as the list was then, and what became of it. */
export const cartLine = pgTable(
  "cart_line",
  {
    runId: uuid()
      .notNull()
      .references(() => cartRun.id, { onDelete: "cascade" }),
    /** From 1. */
    position: integer().notNull(),
    name: text().notNull(),
    amounts: jsonb().$type<Amount[]>().notNull(),
    vague: boolean().notNull(),
    /** Null until there is a report. */
    status: text({ enum: lineStatuses }),
    product: text(),
    brand: text(),
    size: text(),
    /** How many of the product. */
    count: integer(),
    /** Of one, in the household's currency. */
    price: numeric({ precision: 9, scale: 2, mode: "number" }),
    url: text(),
    reason: text(),
  },
  (table) => [
    primaryKey({ columns: [table.runId, table.position] }),
    check("cart_line_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("cart_line_count_positive", sql`${table.count} > 0`),
    check("cart_line_price_not_negative", sql`${table.price} >= 0`),
  ]
)

/** What was bought, until someone puts it away. */
export const purchase = pgTable(
  "purchase",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** That of the list. */
    name: text().notNull(),
    /** What the online cart had for it. */
    product: text(),
    /** What was needed, to buy it again if it never came. */
    amounts: jsonb().$type<Amount[]>().notNull(),
    vague: boolean().notNull(),
    /** What was bought, as far as anyone knows. */
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** When it was put away, or not received. It then no longer counts. */
    settledAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index("purchase_to_settle")
      .on(table.createdAt)
      .where(sql`${table.settledAt} is null`),
    check("purchase_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("purchase_quantity_positive", sql`${table.quantity} > 0`),
  ]
)

/** How often each name was added by hand, to suggest it again. */
export const extraHabit = pgTable("extra_habit", {
  key: text().primaryKey(),
  /** As last written. */
  name: text().notNull(),
  times: integer().notNull().default(1),
  lastAddedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** What can change about something at home. */
export type StockState = {
  name: string
  location: Location
  /** Measured, or not: then it has a level. */
  quantity: number | null
  unit: Unit | null
  level: Level | null
  isFinished: boolean
  /** Absent from the oldest movements. */
  isUncertain?: boolean
  /** Absent from the oldest movements. */
  useBy?: string | null
}

/**
 * Something at home. Its name finds its ingredient when the stock is read, so
 * the catalog can change freely. Finished, it stays for its history.
 */
export const stockItem = pgTable(
  "stock_item",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** See ingredients/key.ts. */
    key: text().notNull(),
    name: text().notNull(),
    location: text({ enum: locations }).notNull(),
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    level: text({ enum: levels }),
    isFinished: boolean().notNull().default(false),
    /** What was cooked says otherwise. See also isOld in pantry/names.ts. */
    isUncertain: boolean().notNull().default(false),
    /** Read on the package. An estimate is never saved: see pantry/use-by.ts. */
    useBy: date({ mode: "string" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("stock_item_key").on(table.key),
    check("stock_item_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("stock_item_quantity_positive", sql`${table.quantity} > 0`),
    check(
      "stock_item_quantity_or_level",
      sql`num_nonnulls(${table.quantity}, ${table.level}) = 1 and (${table.unit} is null or ${table.quantity} is not null)`
    ),
  ]
)

/**
 * What a scanned code is, remembered to need nobody the next time. Apart from
 * the rest: what comes from Open Food Facts has its own license.
 */
export const barcode = pgTable(
  "barcode",
  {
    /** See pantry/barcode.ts. */
    code: text().primaryKey(),
    /** What it is called in the pantry. */
    name: text().notNull(),
    /** What is written on the package. */
    product: text(),
    brand: text(),
    /** What a full one contains. */
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    source: text({ enum: barcodeSources }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("barcode_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("barcode_quantity_positive", sql`${table.quantity} > 0`),
  ]
)

/** A product to buy again when little is left. Found by name, like the stock. */
export const restock = pgTable(
  "restock",
  {
    key: text().primaryKey(),
    name: text().notNull(),
    /** Below this amount. Null for almost empty. */
    quantity: numeric({ precision: 9, scale: 3, mode: "number" }),
    unit: text({ enum: units }),
    /** When someone last answered the suggestion. */
    settledAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check("restock_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("restock_quantity_positive", sql`${table.quantity} > 0`),
  ]
)

/** A change of the stock: the only way it changes, so that it can be undone. */
export const stockMovement = pgTable(
  "stock_movement",
  {
    /** In the order they happened. */
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    itemId: uuid()
      .notNull()
      .references(() => stockItem.id, { onDelete: "cascade" }),
    reason: text({ enum: movementReasons }).notNull(),
    /** Null when it was put away. */
    before: jsonb().$type<StockState>(),
    after: jsonb().$type<StockState>().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp({ withTimezone: true }),
    /** The meal that used it. */
    mealId: uuid().references(() => plannedMeal.id, { onDelete: "set null" }),
  },
  (table) => [
    index("stock_movement_item").on(table.itemId),
    index("stock_movement_meal").on(table.mealId),
  ]
)

/** An AI service, online or local, that speaks the OpenAI protocol. */
export const aiProvider = pgTable(
  "ai_provider",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    /** What comes before "/chat/completions". */
    url: text().notNull(),
    /** Encrypted: see ai/key.server.ts. Null when the service needs none. */
    encryptedKey: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("ai_provider_name_not_blank", sql`btrim(${table.name}) <> ''`),
  ]
)

/** Which AI does what. A task without a row is not done by an AI. */
export const aiTask = pgTable("ai_task", {
  task: text({ enum: aiTasks }).primaryKey(),
  providerId: uuid()
    .notNull()
    .references(() => aiProvider.id, { onDelete: "cascade" }),
  model: text().notNull(),
  /** Tried when the first one fails. */
  fallbackModel: text(),
})

/** A photo. Its files are in the storage, under its id. */
export const photo = pgTable(
  "photo",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text({ enum: photoKinds }).notNull(),
    /** Of the largest version, in pixels. */
    width: integer().notNull(),
    height: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "photo_dimensions_positive",
      sql`${table.width} > 0 and ${table.height} > 0`
    ),
  ]
)

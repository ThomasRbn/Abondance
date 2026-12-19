import { and, asc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm"
import type { AiError } from "@/ai/ai.schema"
import { readRecipeFromPhotos } from "@/ai/ai.server"
import type { Database, Transaction } from "@/db/client"
import { importPage, photo, recipe, recipeImport } from "@/db/schema"
import type { Outcome } from "@/jobs/jobs.server"
import { createFormatter } from "@/lib/regional"
import { baseLocale, isLocale, type Locale } from "@/paraglide/runtime"
import type { ProcessedImage } from "@/photos/image.server"
import {
  deletePhotoFiles,
  readPhoto,
  storePhotos,
} from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { readSettings } from "@/settings/settings.server"
import type {
  ImportError,
  ImportState,
  PendingImport,
  SecondReading,
} from "./import-status"
import { isEmptyReading, recipeOfRead } from "./read-recipe"
import {
  createRecipeToReview,
  pagesOf as pagesOfRecipe,
} from "./recipes.server"

type Wake = (tx: Transaction) => Promise<void>

/** Failures that go away by themselves: the import is never given up. */
const temporary = new Set<AiError>([
  "RATE_LIMITED",
  "UNAVAILABLE",
  "UNREACHABLE",
])
/** Times an import may be started without ever getting an answer. */
const maxAttempts = 5

/** Saves the pages of a recipe, to be read when its turn comes. */
export function createImport(
  db: Database,
  storage: Storage,
  pages: ProcessedImage[],
  language: Locale,
  wake: Wake
): Promise<string> {
  return storePhotos(db, storage, "source", pages, async (tx, photoIds) => {
    const [row] = await tx
      .insert(recipeImport)
      .values({ language })
      .returning({ id: recipeImport.id })
    if (!row) throw new Error("The import was not created")
    await tx.insert(importPage).values(
      photoIds.map((photoId, position) => ({
        photoId,
        importId: row.id,
        position,
      }))
    )
    await wake(tx)
    return row.id
  })
}

const retryInMinutes = sql<
  number | null
>`greatest(1, ceil(extract(epoch from ${recipeImport.retryAt} - now()) / 60))::integer`
const stateFields = {
  status: recipeImport.status,
  error: recipeImport.error,
  retryInMinutes: sql<
    number | null
  >`case when ${recipeImport.retryAt} is not null then ${retryInMinutes} end`,
}

/** Those that have not given a recipe yet, in the order they were added. */
export function listImports(db: Database): Promise<PendingImport[]> {
  return db
    .select({
      id: recipeImport.id,
      ...stateFields,
      firstPageId: importPage.photoId,
    })
    .from(recipeImport)
    .leftJoin(
      importPage,
      and(eq(importPage.importId, recipeImport.id), eq(importPage.position, 0))
    )
    .where(and(ne(recipeImport.status, "done"), isNull(recipeImport.rereadOf)))
    .orderBy(asc(recipeImport.createdAt), asc(recipeImport.id))
}

export async function readImport(
  db: Database,
  id: string
): Promise<ImportState | null> {
  const [row] = await db
    .select({ ...stateFields, recipeId: recipeImport.recipeId })
    .from(recipeImport)
    .where(eq(recipeImport.id, id))
  return row ?? null
}

/**
 * Has the pages of a recipe read again, by one model. The recipe does not
 * change: see readSecondReading. False when there is nothing to check anymore.
 */
export function readAgain(
  db: Database,
  recipeId: string,
  model: string,
  language: Locale,
  wake: Wake
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // One at a time: it could be approved, or read again by someone else.
    const [found] = await tx
      .select({ status: recipe.status })
      .from(recipe)
      .where(eq(recipe.id, recipeId))
      .for("update")
    if (found?.status !== "to_review") return false
    if ((await pagesOfRecipe(tx, recipeId)).length === 0) return false
    const [current] = await tx
      .select({ status: recipeImport.status })
      .from(recipeImport)
      .where(eq(recipeImport.rereadOf, recipeId))
    // Asked twice, by two people or in two tabs.
    if (current?.status === "waiting" || current?.status === "reading") {
      return true
    }
    await tx.delete(recipeImport).where(eq(recipeImport.rereadOf, recipeId))
    await tx
      .insert(recipeImport)
      .values({ language, model, rereadOf: recipeId })
    await wake(tx)
    return true
  })
}

export async function readSecondReading(
  db: Database,
  recipeId: string
): Promise<SecondReading | null> {
  const [row] = await db
    .select({
      id: recipeImport.id,
      ...stateFields,
      model: recipeImport.model,
      reading: recipeImport.reading,
    })
    .from(recipeImport)
    .where(eq(recipeImport.rereadOf, recipeId))
  return row ?? null
}

/** Tries again now, whatever stopped it. False when there is nothing to try. */
export function retryImport(
  db: Database,
  id: string,
  wakeNow: Wake
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(recipeImport)
      .set({ status: "waiting", error: null, retryAt: null, attempts: 0 })
      .where(
        and(
          eq(recipeImport.id, id),
          inArray(recipeImport.status, ["waiting", "failed"])
        )
      )
      .returning({ id: recipeImport.id })
    if (updated.length === 0) return false
    await wakeNow(tx)
    return true
  })
}

/**
 * Gives up on an import, with its pages. Leaves its recipe, if it has one, and
 * the one it was reading again.
 */
export async function deleteImport(
  db: Database,
  storage: Storage,
  id: string
): Promise<void> {
  const photoIds = await db.transaction(async (tx) => {
    // Waits for a recipe being saved: its pages are then no longer here.
    const [row] = await tx
      .select({ status: recipeImport.status, rereadOf: recipeImport.rereadOf })
      .from(recipeImport)
      .where(eq(recipeImport.id, id))
      .for("update")
    if (!row || (row.status === "done" && !row.rereadOf)) return []
    const pages = await pagesOf(tx, id)
    await tx.delete(recipeImport).where(eq(recipeImport.id, id))
    if (pages.length > 0) await tx.delete(photo).where(inArray(photo.id, pages))
    return pages
  })
  for (const photoId of photoIds) await deletePhotoFiles(storage, photoId)
}

async function pagesOf(db: Database | Transaction, importId: string) {
  const rows = await db
    .select({ photoId: importPage.photoId })
    .from(importPage)
    .where(eq(importPage.importId, importId))
    .orderBy(asc(importPage.position))
  return rows.map(({ photoId }) => photoId)
}

type Claimed = {
  id: string
  language: string
  attempts: number
  rereadOf: string | null
  model: string | null
}

/** Takes the next import to read. The queue runs one job at a time. */
function claim(db: Database): Promise<Claimed | null> {
  return db.transaction(async (tx) => {
    // Whatever was being read was cut off: nobody else is reading.
    await tx
      .update(recipeImport)
      .set({ status: "waiting" })
      .where(eq(recipeImport.status, "reading"))
    await tx
      .update(recipeImport)
      .set({
        status: "failed",
        error: sql`coalesce(${recipeImport.error}, 'FAILED')`,
        retryAt: null,
      })
      .where(
        and(
          eq(recipeImport.status, "waiting"),
          gte(recipeImport.attempts, maxAttempts)
        )
      )
    // One that gets no answer must not hold back the others.
    const [next] = await tx
      .select({ id: recipeImport.id })
      .from(recipeImport)
      .where(eq(recipeImport.status, "waiting"))
      .orderBy(
        asc(recipeImport.attempts),
        asc(recipeImport.createdAt),
        asc(recipeImport.id)
      )
      .limit(1)
      .for("update")
    if (!next) return null
    const [claimed] = await tx
      .update(recipeImport)
      .set({
        status: "reading",
        retryAt: null,
        attempts: sql`${recipeImport.attempts} + 1`,
      })
      .where(eq(recipeImport.id, next.id))
      .returning({
        id: recipeImport.id,
        language: recipeImport.language,
        attempts: recipeImport.attempts,
        rereadOf: recipeImport.rereadOf,
        model: recipeImport.model,
      })
    return claimed ?? null
  })
}

/** Still ours: not deleted, and not taken over by another process. */
const isOurs = ({ id, attempts }: Claimed) =>
  and(
    eq(recipeImport.id, id),
    eq(recipeImport.status, "reading"),
    eq(recipeImport.attempts, attempts)
  )

/**
 * Reads the next import and saves its recipe, for someone to check, or what a
 * second reading found. Says whether the queue should go on, pause, or stop until there is more.
 */
export async function readNextImport(
  db: Database,
  storage: Storage,
  pauseMinutes: number
): Promise<Outcome> {
  const claimed = await claim(db)
  if (!claimed) return null
  const fail = async (error: ImportError): Promise<Outcome> => {
    await db
      .update(recipeImport)
      .set({ status: "failed", error })
      .where(isOurs(claimed))
    return "read"
  }

  const { rereadOf, model } = claimed
  const photoIds = rereadOf
    ? await pagesOfRecipe(db, rereadOf)
    : await pagesOf(db, claimed.id)
  if (photoIds.length === 0) return fail("FAILED")
  const pages = []
  for (const id of photoIds) {
    const data = await readPhoto(db, storage, id, "large")
    if (!data) return fail("FAILED")
    pages.push({ type: "image/webp", data })
  }
  const result = await readRecipeFromPhotos(db, pages, model)

  if (!result.ok) {
    const isTemporary = temporary.has(result.error)
    if (!isTemporary && result.error !== "TIMEOUT") return fail(result.error)
    await db
      .update(recipeImport)
      .set({
        status: "waiting",
        error: result.error,
        retryAt: sql`now() + ${pauseMinutes} * interval '1 minute'`,
        // Not its fault. A timeout may be: those pages could be too much.
        ...(isTemporary && { attempts: claimed.attempts - 1 }),
      })
      .where(isOurs(claimed))
    return "paused"
  }
  if (isEmptyReading(result.data)) return fail("NO_RECIPE")

  const language = isLocale(claimed.language) ? claimed.language : baseLocale
  const settings = await readSettings(db)
  const { number } = createFormatter(language, settings)
  const reading = recipeOfRead(
    result.data,
    settings.defaultServings,
    (value) => number(value, { maximumFractionDigits: 3 }),
    language
  )
  if (rereadOf) {
    await db
      .update(recipeImport)
      .set({ status: "done", error: null, reading })
      .where(isOurs(claimed))
    return "read"
  }
  await db.transaction(async (tx) => {
    const [ours] = await tx
      .select({ id: recipeImport.id })
      .from(recipeImport)
      .where(isOurs(claimed))
      .for("update")
    if (!ours) return
    const recipeId = await createRecipeToReview(
      tx,
      reading.recipe,
      reading.toCheck,
      photoIds
    )
    // The pages now belong to the recipe.
    await tx.delete(importPage).where(eq(importPage.importId, claimed.id))
    await tx
      .update(recipeImport)
      .set({ status: "done", error: null, recipeId })
      .where(eq(recipeImport.id, claimed.id))
  })
  return "read"
}

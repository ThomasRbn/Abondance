import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import type { Database, Transaction } from "@/db/client"
import { photo } from "@/db/schema"
import { type ImageResult, processImage } from "./image.server"
import { type PhotoKind, type PhotoSize, photoSizeNames } from "./sizes"
import type { Storage } from "./storage.server"

const folder = "photos"

const keyOf = (id: string, size: PhotoSize) => `${folder}/${id}/${size}.webp`
const keysOf = (id: string) => photoSizeNames.map((size) => keyOf(id, size))

export type SavePhotoResult =
  { ok: true; id: string } | Extract<ImageResult, { ok: false }>

/**
 * Stores a photo sent by someone, without its metadata. `attach` links it to
 * what it shows, in the same transaction: if it throws, nothing is kept.
 */
export async function savePhoto(
  db: Database,
  storage: Storage,
  upload: { kind: PhotoKind; data: Uint8Array },
  attach?: (tx: Transaction, id: string) => Promise<void>
): Promise<SavePhotoResult> {
  const result = await processImage(upload.data)
  if (!result.ok) return result
  const { width, height, files } = result.image
  const id = randomUUID()
  try {
    // Files first: a photo in the database always has them.
    for (const size of photoSizeNames) {
      await storage.write(keyOf(id, size), files[size])
    }
    await db.transaction(async (tx) => {
      await tx.insert(photo).values({ id, kind: upload.kind, width, height })
      await attach?.(tx, id)
    })
  } catch (error) {
    await deletePhotoFiles(storage, id)
    throw error
  }
  return { ok: true, id }
}

/** Deletes a photo and its files. Does nothing if it is already gone. */
export async function deletePhoto(
  db: Database,
  storage: Storage,
  id: string
): Promise<void> {
  const deleted = await db
    .delete(photo)
    .where(eq(photo.id, id))
    .returning({ id: photo.id })
  if (deleted.length > 0) await deletePhotoFiles(storage, id)
}

/**
 * Deletes the files of a photo that is no longer in the database. Never throws:
 * a file left behind shows nowhere, and is reported at the next start.
 */
export async function deletePhotoFiles(
  storage: Storage,
  id: string
): Promise<void> {
  try {
    await storage.delete(keysOf(id))
  } catch (error) {
    console.error(`The files of photo ${id} were not deleted:`, error)
  }
}

/** One version of a photo, or null when it does not exist. */
export async function readPhoto(
  db: Database,
  storage: Storage,
  id: string,
  size: PhotoSize
): Promise<Uint8Array<ArrayBuffer> | null> {
  const [known] = await db
    .select({ id: photo.id })
    .from(photo)
    .where(eq(photo.id, id))
  return known ? storage.read(keyOf(id, size)) : null
}

/** Compares the photos in the database with the stored files. */
export async function checkPhotos(db: Database, storage: Storage) {
  const files = new Set(await storage.list(folder))
  const photos = await db.select({ id: photo.id }).from(photo)
  const expected = new Set(photos.flatMap(({ id }) => keysOf(id)))
  return {
    count: photos.length,
    /** Photos that lack at least one of their files. */
    incomplete: photos
      .map(({ id }) => id)
      .filter((id) => keysOf(id).some((key) => !files.has(key))),
    /** Files that belong to no photo. */
    unknown: [...files].filter((key) => !expected.has(key)).sort(),
  }
}

const shown = 20

function listed(items: string[]): string {
  // Quoted: a file name could contain anything, even a line break.
  const names = items.slice(0, shown).map((item) => JSON.stringify(item))
  const more = items.length - shown
  return names.join(", ") + (more > 0 ? ` and ${more} more` : "")
}

/**
 * Logs photos without their files, and files without their photo: what a
 * restore can leave when the two were not saved together. Run at startup.
 */
export async function reportPhotos(
  db: Database,
  storage: Storage
): Promise<void> {
  try {
    const { count, incomplete, unknown } = await checkPhotos(db, storage)
    if (incomplete.length > 0) {
      console.warn(
        `Photos without their files (${incomplete.length}): ${listed(incomplete)}`
      )
    }
    if (unknown.length > 0) {
      console.warn(
        `Files without their photo (${unknown.length}): ${listed(unknown)}`
      )
    }
    if (count > 0 && incomplete.length + unknown.length === 0) {
      console.log(`Photos checked: ${count}, all with their files.`)
    }
  } catch (error) {
    console.error("The photos could not be checked:", error)
  }
}

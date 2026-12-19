import type { Database } from "@/db/client"
import { plainText } from "@/lib/plain-text"
import { readPhoto } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { readRecipe } from "./recipes.server"
import { type ExportedRecipe, exportFormat, exportVersion } from "./transfer"

async function exportRecipe(
  db: Database,
  storage: Storage,
  id: string
): Promise<ExportedRecipe | null> {
  const recipe = await readRecipe(db, id)
  // Imported elsewhere, it would count as approved.
  if (recipe?.status !== "approved") return null
  const { version: _, photoId, status, toCheck, pageIds, ...content } = recipe
  const data = photoId && (await readPhoto(db, storage, photoId, "large"))
  return {
    ...content,
    photo: data
      ? { type: "image/webp", data: Buffer.from(data).toString("base64") }
      : null,
  }
}

async function* write(db: Database, storage: Storage, ids: string[]) {
  const header = {
    format: exportFormat,
    version: exportVersion,
    exportedAt: new Date().toISOString(),
  }
  // Written by hand around the recipes, which are too many to hold at once.
  yield `${JSON.stringify(header).slice(0, -1)},"recipes":[`
  let separator = "\n"
  for (const id of ids) {
    const recipe = await exportRecipe(db, storage, id)
    if (!recipe) continue
    yield separator + JSON.stringify(recipe)
    separator = ",\n"
  }
  yield "\n]}\n"
}

/**
 * The file with these recipes and their photos, in docs/recipe-format.md.
 * Reads one recipe at a time, as fast as the file is downloaded. Recipes
 * deleted in the meantime are left out. If anything else fails, the download
 * does too, rather than giving a file that lacks something.
 */
export function exportRecipes(
  db: Database,
  storage: Storage,
  ids: string[]
): ReadableStream<Uint8Array<ArrayBuffer>> {
  const parts = write(db, storage, ids)
  const encoder = new TextEncoder()
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await parts.next()
        if (done) controller.close()
        else controller.enqueue(encoder.encode(value))
      } catch (error) {
        console.error("The export stopped:", error)
        controller.error(error)
      }
    },
    async cancel() {
      await parts.return()
    },
  })
}

/** "abondance-tarte-aux-pommes.json", or with the date for several recipes. */
export function exportFileName(titles: string[], date: Date): string {
  const [title] = titles
  const name =
    titles.length === 1 && title
      ? plainText(title)
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 60)
          .replace(/^-|-$/g, "")
      : ""
  return `abondance-${name || date.toISOString().slice(0, 10)}.json`
}

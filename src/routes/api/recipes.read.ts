import { createFileRoute } from "@tanstack/react-router"
import { readRecipeFromPhotos } from "@/ai/ai.server"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { readBody } from "@/lib/read-body.server"
import { createFormatter } from "@/lib/regional"
import { getLocale } from "@/paraglide/runtime"
import { type ProcessedImage, processImage } from "@/photos/image.server"
import { maxPhotoBytes } from "@/photos/sizes"
import { getStorage } from "@/photos/storage.server"
import {
  maxPages,
  type ReadAnswer,
  type ReadLine,
  readHeader,
  type ServerStep,
} from "@/recipes/photo-import"
import { isEmptyReading, recipeOfRead } from "@/recipes/read-recipe"
import { createRecipeToReview } from "@/recipes/recipes.server"
import { readSettings } from "@/settings/settings.server"

const headers = { "Cache-Control": "no-store" }
const answer = (status: number) => new Response(null, { status, headers })

/** The files sent as "page", or null when the body is something else. */
async function readFiles(
  body: Uint8Array,
  type: string
): Promise<File[] | null> {
  try {
    const form = await new Response(new Uint8Array(body), {
      headers: { "Content-Type": type },
    }).formData()
    const pages = form.getAll("page")
    return pages.every((page) => page instanceof File) ? pages : null
  } catch {
    return null
  }
}

/** Reads the pages, then saves the recipe for someone to check. */
async function readAndSave(
  images: ProcessedImage[],
  onStep: (step: ServerStep) => void,
  isCancelled: () => boolean
): Promise<ReadAnswer> {
  const db = getDb()
  const result = await readRecipeFromPhotos(
    db,
    images.map(({ files }) => ({ type: "image/webp", data: files.large })),
    (attempt) => onStep(attempt === "first" ? "read" : "retry")
  )
  if (!result.ok) return result
  // Nobody waits for it any more: it would come as a surprise.
  if (isCancelled() || isEmptyReading(result.data)) {
    return { ok: true, recipeId: null }
  }
  const settings = await readSettings(db)
  const { number } = createFormatter(getLocale(), settings)
  const { recipe, toCheck } = recipeOfRead(
    result.data,
    settings.defaultServings,
    (value) => number(value, { maximumFractionDigits: 3 })
  )
  const recipeId = await createRecipeToReview(
    db,
    getStorage(),
    recipe,
    toCheck,
    images
  )
  return { ok: true, recipeId }
}

/** Says what it is doing while it reads, then answers: one JSON a line. */
function readAloud(images: ProcessedImage[]): Response {
  const encoder = new TextEncoder()
  let left = false
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: ReadLine) => {
        if (!left)
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      }
      try {
        const answer = await readAndSave(
          images,
          (step) => send({ step }),
          () => left
        )
        send({ answer })
      } catch (error) {
        // Without an answer, the page says that the reading failed.
        console.error("A recipe was not read:", error)
      }
      if (!left) controller.close()
    },
    cancel() {
      left = true
    },
  })
  return new Response(body, {
    headers: {
      ...headers,
      "Content-Type": "application/x-ndjson",
      // nginx would otherwise hold the steps back until the answer.
      "X-Accel-Buffering": "no",
    },
  })
}

/**
 * Reads a recipe on photos of its pages, with the configured AI. Both are kept
 * once it is read, and the recipe waits to be checked.
 */
export const Route = createFileRoute("/api/recipes/read")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await getCurrentUser())) return answer(401)
        const type = request.headers.get("content-type") ?? ""
        if (
          !request.headers.has(readHeader) ||
          !type.startsWith("multipart/form-data")
        ) {
          return answer(415)
        }
        try {
          const body = await readBody(request, maxPhotoBytes)
          if (!body) return answer(413)
          const files = await readFiles(body, type)
          if (!files || files.length < 1 || files.length > maxPages) {
            return answer(400)
          }
          const images: ProcessedImage[] = []
          for (const file of files) {
            // Checked, and without the location where it was taken.
            const result = await processImage(
              new Uint8Array(await file.arrayBuffer())
            )
            if (!result.ok) {
              return answer(result.error === "TOO_LARGE" ? 413 : 422)
            }
            images.push(result.image)
          }
          return readAloud(images)
        } catch (error) {
          console.error("A recipe was not read:", error)
          return answer(503)
        }
      },
    },
  },
})

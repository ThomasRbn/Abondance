import type { AiResult } from "@/ai/ai.schema"
import type { ReadRecipe } from "@/ai/convert"
import { photoSizes } from "@/photos/sizes"

/** Pages of one recipe that can be read at once. */
export const maxPages = 6

/**
 * A page on another site cannot send this header: the browser would ask for
 * permission first, and gets none.
 */
export const readHeader = "X-Abondance"

export type ReadAnswer = AiResult<ReadRecipe>

/** The server answered something else than a reading, such as "too large". */
export class ReadFailed extends Error {
  readonly status: number
  constructor(status: number) {
    super(`HTTP ${status}`)
    this.status = status
  }
}

/** The PDF asks for a password. */
export class PdfLocked extends Error {}

/** The first pages of a PDF, as photos, and how many it has in all. */
export type PdfPages = { pages: File[]; total: number }

/** Sends the pages of a recipe, in order, to be read by the configured AI. */
export async function readPages(
  pages: Blob[],
  signal: AbortSignal
): Promise<ReadAnswer> {
  const body = new FormData()
  for (const page of pages) body.append("page", page)
  const response = await fetch("/api/recipes/read", {
    method: "POST",
    headers: { [readHeader]: "1" },
    body,
    signal,
  })
  if (!response.ok) throw new ReadFailed(response.status)
  return response.json()
}

/**
 * Turns a photo by quarters, clockwise, and makes it as small as it can be
 * read: a phone's photo is several times heavier. Fails if it is not a photo.
 */
export async function preparePage(file: Blob, turns: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const scale = Math.min(1, photoSizes.large / Math.max(width, height))
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
    const canvas = document.createElement("canvas")
    const sideways = turns % 2 === 1
    canvas.width = sideways ? h : w
    canvas.height = sideways ? w : h
    const context = canvas.getContext("2d")
    if (!context) throw new Error("No canvas")
    // A transparent image would turn black in JPEG.
    context.fillStyle = "white"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.translate(canvas.width / 2, canvas.height / 2)
    context.rotate((turns * Math.PI) / 2)
    context.imageSmoothingQuality = "high"
    context.drawImage(bitmap, -w / 2, -h / 2, w, h)
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("No image"))),
        "image/jpeg",
        0.9
      )
    )
  } finally {
    bitmap.close()
  }
}

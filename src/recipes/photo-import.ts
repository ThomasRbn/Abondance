import type { AiFailure } from "@/ai/ai.schema"
import { photoSizes } from "@/photos/sizes"

/** Pages of one recipe that can be read at once. */
export const maxPages = 6

/**
 * A page on another site cannot send this header: the browser would ask for
 * permission first, and gets none.
 */
export const readHeader = "X-Abondance"

/** The recipe to review, or null when there was none on the pages. */
export type ReadAnswer = { ok: true; recipeId: string | null } | AiFailure

/** What the server is doing: "retry" is with the fallback model. */
export type ServerStep = "read" | "retry"

/** What the server sends, one per line: steps as they start, then the answer. */
export type ReadLine = { step: ServerStep } | { answer: ReadAnswer }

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
  onStep: (step: ServerStep) => void,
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
  if (!response.ok || !response.body) throw new ReadFailed(response.status)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) throw new Error("The answer was cut off")
    text += decoder.decode(value, { stream: true })
    const lines = text.split("\n")
    text = lines.pop() ?? ""
    for (const json of lines) {
      const line: ReadLine = JSON.parse(json)
      if ("answer" in line) return line.answer
      onStep(line.step)
    }
  }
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

import { photoSizes } from "@/photos/sizes"
import type { ImportError, ImportState } from "./import-status"

/** Pages of one recipe that can be read at once. */
export const maxPages = 6

/**
 * A page on another site cannot send this header: the browser would ask for
 * permission first, and gets none.
 */
export const readHeader = "X-Abondance"

export type ReadAnswer =
  | { status: "done"; recipeId: string }
  /** It goes on by itself later: a limit was reached, or a service is down. */
  | { status: "paused" }
  | { status: "failed"; error: ImportError }

/** What an import that was sent is doing: "wait" is for others to be read. */
export type ServerStep = "wait" | "read"

/** Why a reading is aborted, rather than only left to go on alone. */
export const cancelled = "cancelled"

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

async function sendPages(pages: Blob[], signal: AbortSignal): Promise<string> {
  const body = new FormData()
  for (const page of pages) body.append("page", page)
  const response = await fetch("/api/recipes/read", {
    method: "POST",
    headers: { [readHeader]: "1" },
    body,
    signal,
  })
  if (!response.ok) throw new ReadFailed(response.status)
  const { id }: { id: string } = await response.json()
  return id
}

/**
 * Sends the pages of a recipe, in order, then follows their reading. Once they
 * are sent, aborting only stops following, unless it is to cancel.
 */
export async function readPages(
  pages: Blob[],
  onStep: (step: ServerStep) => void,
  signal: AbortSignal,
  imports: {
    get: (id: string) => Promise<ImportState | null>
    remove: (id: string) => Promise<unknown>
  },
  interval = 1000
): Promise<ReadAnswer> {
  const id = await sendPages(pages, signal)
  let lost = 0
  while (!signal.aborted) {
    let state: ImportState | null
    try {
      state = await imports.get(id)
      lost = 0
    } catch {
      // A phone that slept, or a short cut. The server goes on without us.
      lost += 1
      if (lost >= 10) return { status: "paused" }
      await wait(interval, signal)
      continue
    }
    if (!state) return { status: "failed", error: "FAILED" }
    if (state.status === "done" && state.recipeId) {
      return { status: "done", recipeId: state.recipeId }
    }
    if (state.status === "failed") {
      // The pages are still on screen: sending them again makes a new one.
      await imports.remove(id).catch(() => {})
      return { status: "failed", error: state.error ?? "FAILED" }
    }
    if (state.retryInMinutes !== null) return { status: "paused" }
    onStep(state.status === "reading" ? "read" : "wait")
    await wait(interval, signal)
  }
  if (signal.reason === cancelled) await imports.remove(id)
  signal.throwIfAborted()
  return { status: "paused" }
}

/** Ends early when aborted. */
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", end)
      resolve()
    }
    const timer = setTimeout(end, ms)
    signal.addEventListener("abort", end)
    if (signal.aborted) end()
  })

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

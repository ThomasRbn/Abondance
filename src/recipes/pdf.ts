import {
  GlobalWorkerOptions,
  getDocument,
  PasswordException,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs"
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"
import { photoSizes } from "@/photos/sizes"
import { PdfLocked, type PdfPages } from "@/recipes/photo-import"

GlobalWorkerOptions.workerSrc = workerUrl

/**
 * Files pdf.js asks for by name, only for some PDFs: decoders for scanned
 * pages, fonts the PDF does not contain, and character tables. Without them,
 * it leaves blanks and reports no error.
 */
const assets: Record<string, string> = import.meta.glob(
  [
    "/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
    "/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}",
    "/node_modules/pdfjs-dist/cmaps/*.bcmap",
  ],
  { query: "?url&no-inline", import: "default", eager: true }
)
const assetUrls = new Map(
  Object.entries(assets).map(([path, url]) => [path.split("/").pop(), url])
)

class AssetFactory {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = assetUrls.get(filename)
    const response = url ? await fetch(url) : null
    if (!response?.ok) throw new Error(`Missing: ${filename}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

/** Draws a page, as large as a photo is sent to the AI. */
async function drawPage(page: PDFPageProxy): Promise<Blob> {
  const { width, height } = page.getViewport({ scale: 1 })
  const scale = photoSizes.large / Math.max(width, height)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("No image"))),
        "image/jpeg",
        0.95
      )
    )
  } finally {
    // Some phones keep the memory of a canvas until it is emptied.
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}

/** Turns the first pages of a PDF into photos, `max` at most. */
export async function drawPdf(
  file: File,
  max: number,
  signal: AbortSignal
): Promise<PdfPages> {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    BinaryDataFactory: AssetFactory,
    useWorkerFetch: false,
  })
  try {
    const pdf = await task.promise
    const pages: File[] = []
    for (let number = 1; number <= Math.min(max, pdf.numPages); number++) {
      signal.throwIfAborted()
      const photo = await drawPage(await pdf.getPage(number))
      pages.push(new File([photo], `${number}.jpg`, { type: photo.type }))
    }
    return { pages, total: pdf.numPages }
  } catch (error) {
    throw error instanceof PasswordException ? new PdfLocked() : error
  } finally {
    await task.destroy()
  }
}

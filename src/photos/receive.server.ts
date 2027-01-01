import { readBody } from "@/lib/read-body.server"
import { type ProcessedImage, processImage } from "./image.server"
import { maxPhotoBytes, sentHeader } from "./sizes"

/** The files sent under a name, or null when the body is something else. */
async function readFiles(
  body: Uint8Array,
  type: string,
  name: string
): Promise<File[] | null> {
  try {
    const form = await new Response(new Uint8Array(body), {
      headers: { "Content-Type": type },
    }).formData()
    const files = form.getAll(name)
    return files.every((file) => file instanceof File) ? files : null
  } catch {
    return null
  }
}

/**
 * The photos of a request from the app, checked and without the location where
 * they were taken, or the HTTP status that refuses them.
 */
export async function receivePhotos(
  request: Request,
  name: string,
  max: number
): Promise<ProcessedImage[] | number> {
  const type = request.headers.get("content-type") ?? ""
  if (
    !request.headers.has(sentHeader) ||
    !type.startsWith("multipart/form-data")
  ) {
    return 415
  }
  const body = await readBody(request, maxPhotoBytes)
  if (!body) return 413
  const files = await readFiles(body, type, name)
  if (!files || files.length < 1 || files.length > max) return 400
  const images: ProcessedImage[] = []
  for (const file of files) {
    const result = await processImage(new Uint8Array(await file.arrayBuffer()))
    if (!result.ok) return result.error === "TOO_LARGE" ? 413 : 422
    images.push(result.image)
  }
  // Given up while it was being sent.
  return request.signal.aborted ? 400 : images
}

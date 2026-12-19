import sharp from "sharp"
import { type PhotoSize, photoSizes } from "./sizes"

export const imageLimits = {
  /** What a phone's camera produces, with room to spare. */
  bytes: 25 * 1024 * 1024,
  /** A small file can unfold into a huge image that fills the memory. */
  pixels: 100_000_000,
}

// Only photos: no SVG, PDF and the like, which can do more than show pixels.
sharp.block({ operation: ["VipsForeignLoad"] })
sharp.unblock({
  operation: [
    "VipsForeignLoadJpeg",
    "VipsForeignLoadPng",
    "VipsForeignLoadWebp",
    "VipsForeignLoadHeif",
  ],
})

export type ProcessedImage = {
  /** Of the large version, once turned the right way up. */
  width: number
  height: number
  files: Record<PhotoSize, Uint8Array>
}

export type ImageResult =
  | { ok: true; image: ProcessedImage }
  /** Too heavy or too many pixels; or not a photo, or a damaged one. */
  | { ok: false; error: "TOO_LARGE" | "UNREADABLE" }

async function convert(input: Uint8Array): Promise<ImageResult> {
  if (input.byteLength > imageLimits.bytes) {
    return { ok: false, error: "TOO_LARGE" }
  }
  try {
    const { width, height } = await sharp(input, {
      limitInputPixels: false,
    }).metadata()
    if (width * height > imageLimits.pixels) {
      return { ok: false, error: "TOO_LARGE" }
    }
    // Writing WebP leaves out all metadata, GPS location included. The
    // orientation is part of it, so it is applied to the pixels first.
    const resize = (from: Uint8Array, size: PhotoSize, quality: number) =>
      sharp(from, {
        limitInputPixels: imageLimits.pixels,
        failOn: "error",
      })
        .autoOrient()
        .resize({
          width: photoSizes[size],
          height: photoSizes[size],
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality })
        .timeout({ seconds: 60 })
        .toBuffer({ resolveWithObject: true })
    const large = await resize(input, "large", 85)
    // From the large version: the original is decoded only once.
    const medium = await resize(large.data, "medium", 80)
    const small = await resize(large.data, "small", 75)
    return {
      ok: true,
      image: {
        width: large.info.width,
        height: large.info.height,
        files: { large: large.data, medium: medium.data, small: small.data },
      },
    }
  } catch {
    return { ok: false, error: "UNREADABLE" }
  }
}

let last: Promise<unknown> = Promise.resolve()

/**
 * Checks that a file is a photo and makes its WebP versions. One at a time:
 * several large photos at once could use up the memory of a small server.
 */
export function processImage(input: Uint8Array): Promise<ImageResult> {
  const result = last.then(() => convert(input))
  last = result
  return result
}

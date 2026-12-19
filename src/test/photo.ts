import sharp from "sharp"

/** A photo as a phone takes it: a red and blue picture, with its location. */
export function phonePhoto({
  width = 600,
  height = 400,
  orientation = 1,
} = {}): Promise<Buffer> {
  const half = { width: Math.ceil(width / 2), height, channels: 3 as const }
  return sharp({ create: { width, height, channels: 3, background: "blue" } })
    .composite([
      { input: { create: { ...half, background: "red" } }, left: 0, top: 0 },
    ])
    .jpeg({ quality: 95 })
    .withExif({
      IFD0: { Make: "SecretPhone", Orientation: String(orientation) },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "48/1 51/1 24/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "2/1 21/1 3/1",
      },
    })
    .withMetadata({ orientation })
    .toBuffer()
}

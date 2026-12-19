import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { phonePhoto } from "@/test/photo"
import { imageLimits, processImage } from "./image.server"

async function processed(input: Uint8Array) {
  const result = await processImage(input)
  if (!result.ok) throw new Error(result.error)
  return result.image
}

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "white" } })

describe("processImage", () => {
  it("removes the location and everything else about the phone", async () => {
    const input = await phonePhoto()
    // The photo does hold them to begin with.
    expect((await sharp(input).metadata()).exif).toBeDefined()
    expect(input.includes("SecretPhone")).toBe(true)

    const { files } = await processed(input)
    for (const file of Object.values(files)) {
      const metadata = await sharp(file).metadata()
      expect(metadata.format).toBe("webp")
      expect(metadata.exif).toBeUndefined()
      expect(metadata.xmp).toBeUndefined()
      expect(metadata.iptc).toBeUndefined()
      expect(metadata.orientation).toBeUndefined()
      const raw = Buffer.from(file)
      for (const trace of ["EXIF", "XMP ", "SecretPhone", "GPS"]) {
        expect(raw.includes(trace), trace).toBe(false)
      }
    }
  })

  it("makes each size, keeping the proportions", async () => {
    const image = await processed(await blank(3000, 1500).jpeg().toBuffer())
    expect([image.width, image.height]).toEqual([2400, 1200])
    const sizes = await Promise.all(
      [image.files.small, image.files.medium, image.files.large].map(
        async (file) => {
          const { width, height } = await sharp(file).metadata()
          return [width, height]
        }
      )
    )
    expect(sizes).toEqual([
      [400, 200],
      [1000, 500],
      [2400, 1200],
    ])
  })

  it("never enlarges a small image", async () => {
    const image = await processed(await blank(30, 20).png().toBuffer())
    expect([image.width, image.height]).toEqual([30, 20])
    const large = await sharp(image.files.large).metadata()
    expect(large.width).toBe(30)
  })

  it("turns a sideways photo the right way up", async () => {
    // 6: the phone was held upright, so red, on the left, goes to the top.
    const image = await processed(await phonePhoto({ orientation: 6 }))
    expect([image.width, image.height]).toEqual([400, 600])
    for (const file of Object.values(image.files)) {
      const { data, info } = await sharp(file)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const top = data.subarray(0, 3)
      const bottom = data.subarray(
        (info.height - 1) * info.width * 3,
        (info.height - 1) * info.width * 3 + 3
      )
      expect(top[0]).toBeGreaterThan(200)
      expect(bottom[2]).toBeGreaterThan(200)
    }
  })

  it.each(["jpeg", "png", "webp", "avif"] as const)(
    "reads %s",
    async (format) => {
      const input = await blank(50, 40).toFormat(format).toBuffer()
      expect((await processed(input)).width).toBe(50)
    }
  )

  it("reads print colors, transparency and extreme shapes", async () => {
    const cmyk = await blank(50, 40).toColourspace("cmyk").jpeg().toBuffer()
    expect((await processed(cmyk)).width).toBe(50)
    const clear = await sharp({
      create: { width: 9, height: 9, channels: 4, background: "#0000" },
    })
      .png()
      .toBuffer()
    expect((await processed(clear)).width).toBe(9)
    const line = await processed(await blank(10_000, 1).png().toBuffer())
    expect([line.width, line.height]).toEqual([2400, 1])
  })

  it("refuses what is not a photo, whatever it claims to be", async () => {
    const jpeg = await blank(200, 200).jpeg().toBuffer()
    const inputs = {
      empty: Buffer.alloc(0),
      text: Buffer.from("not a photo"),
      html: Buffer.from("<script>alert(1)</script>"),
      svg: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><image href="file:///etc/passwd"/></svg>'
      ),
      pdf: Buffer.from("%PDF-1.4\n%%EOF"),
      header: jpeg.subarray(0, 20),
      noise: Buffer.concat([jpeg.subarray(0, 3), Buffer.alloc(5000, 0xab)]),
      gif: await blank(9, 9).gif().toBuffer(),
      tiff: await blank(9, 9).tiff().toBuffer(),
    }
    for (const [name, input] of Object.entries(inputs)) {
      expect(await processImage(input), name).toEqual({
        ok: false,
        error: "UNREADABLE",
      })
    }
  })

  it("refuses a photo cut short", async () => {
    const photo = await phonePhoto({ width: 2000, height: 1500 })
    expect(
      await processImage(photo.subarray(0, Math.floor(photo.length / 2)))
    ).toEqual({ ok: false, error: "UNREADABLE" })
  })

  it("refuses a file that is too heavy without reading it", async () => {
    const tooLarge = { ok: false, error: "TOO_LARGE" }
    expect(await processImage(Buffer.alloc(imageLimits.bytes + 1))).toEqual(
      tooLarge
    )
  })

  it("refuses a small file that unfolds into a huge image", async () => {
    const bomb = await sharp({
      create: {
        width: 12_000,
        height: 12_000,
        channels: 3,
        background: "white",
      },
      limitInputPixels: false,
    })
      .png()
      .toBuffer()
    expect(bomb.byteLength).toBeLessThan(imageLimits.bytes)
    expect(await processImage(bomb)).toEqual({ ok: false, error: "TOO_LARGE" })
  })

  it("goes on after a bad file, with several at once", async () => {
    const good = await phonePhoto()
    const results = await Promise.all(
      [good, Buffer.from("bad"), good].map(processImage)
    )
    expect(results.map((result) => result.ok)).toEqual([true, false, true])
  })
})

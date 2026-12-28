import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { expect, it } from "vitest"
import { prepareZXingModule } from "zxing-wasm/reader"
import { eanBars } from "@/test/ean"
import { barcodeOf, createPasses, isStoreCode } from "./barcode"
import { readCodes } from "./reader"

it("writes a code in one way, with or without its zeros", () => {
  expect(barcodeOf("3017620422003")).toBe("3017620422003")
  expect(barcodeOf("034000470693")).toBe("0034000470693")
  expect(barcodeOf("0034000470693")).toBe("0034000470693")
  expect(barcodeOf("96385074")).toBe("96385074")
  expect(barcodeOf("0000096385074")).toBe("96385074")
  expect(barcodeOf(" 3017620 422003 ")).toBe("3017620422003")
})

it("refuses what was misread, or is something else", () => {
  for (const text of [
    "",
    "3017620422004",
    "301762042200",
    "0000000000000",
    "30176204220031",
    "https://example.com",
    "٣٠١٧٦٢٠٤٢٢٠٠٣",
  ]) {
    expect(barcodeOf(text), text).toBeNull()
  }
})

it("knows the codes that a store prints", () => {
  expect(isStoreCode("2000000000008")).toBe(true)
  expect(isStoreCode("0212345678903")).toBe(true)
  expect(isStoreCode("3017620422003")).toBe(false)
  // Lidl sells products with a short code of its own, always the same.
  expect(isStoreCode("20005825")).toBe(false)
})

it("counts a pass once, and the next one again", () => {
  const passes = createPasses()
  let now = 0
  /** One image every 100 ms, and what counts among them. */
  const film = (seen: string[], images: number) => {
    const found: string[] = []
    for (let i = 0; i < images; i++) {
      now += 100
      found.push(...passes(seen, now))
    }
    return found
  }
  expect(film(["a"], 30)).toEqual(["a"])
  // Missed for a moment: the same pass.
  expect(film([], 9)).toEqual([])
  expect(film(["a"], 5)).toEqual([])
  expect(film([], 10)).toEqual([])
  expect(film(["a"], 5)).toEqual(["a"])
  // Another product takes its place, then both.
  expect(film(["b"], 12)).toEqual(["b"])
  expect(film(["b", "a", "a"], 3)).toEqual(["a"])
})

it("counts the next pass on a phone that reads slowly", () => {
  const passes = createPasses()
  expect(passes(["a"], 0)).toEqual(["a"])
  expect(passes([], 500)).toEqual([])
  expect(passes([], 1000)).toEqual([])
  expect(passes(["a"], 1500)).toEqual(["a"])
})

it("does not count again what was there before the page slept", () => {
  const passes = createPasses()
  expect(passes(["a"], 0)).toEqual(["a"])
  expect(passes([], 60_000)).toEqual([])
  expect(passes(["a"], 60_100)).toEqual([])
})

it("reads the bars of an image, and nothing in an empty one", async () => {
  await prepareZXingModule({
    overrides: {
      wasmBinary: new Uint8Array(
        readFileSync(
          createRequire(import.meta.url).resolve(
            "zxing-wasm/reader/zxing_reader.wasm"
          )
        )
      ).buffer,
    },
    fireImmediately: true,
  })
  const [width, height] = [400, 200]
  const image = (code: string | null) => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255)
    const bars = code ? eanBars(code) : ""
    for (let y = 40; y < 160; y++) {
      for (let x = 0; x < bars.length * 3; x++) {
        if (bars[Math.floor(x / 3)] !== "1") continue
        data.fill(0, (y * width + x + 50) * 4, (y * width + x + 50) * 4 + 3)
      }
    }
    return { data, width, height, colorSpace: "srgb" } as ImageData
  }
  expect(await readCodes(image("3017620422003"))).toEqual(["3017620422003"])
  expect(await readCodes(image("0034000470693"))).toEqual(["0034000470693"])
  expect(await readCodes(image(null))).toEqual([])
})

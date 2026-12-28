import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader"
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url"
import { barcodeOf } from "./barcode"

// Safari has no barcode reader of its own. The same one everywhere behaves the
// same everywhere. Loaded with the camera only: it weighs about 1 MB.

/** Gets the reader ready. It comes from this server, not from a CDN. */
export async function loadReader(): Promise<void> {
  await prepareZXingModule({
    overrides: { locateFile: () => wasmUrl },
    fireImmediately: true,
  })
}

/** The product codes in an image. */
export async function readCodes(image: ImageData): Promise<string[]> {
  const results = await readBarcodes(image, {
    formats: ["EAN13", "EAN8", "UPCA"],
    tryInvert: false,
  })
  return results.flatMap(({ isValid, text }) => {
    const code = isValid ? barcodeOf(text) : null
    return code ? [code] : []
  })
}

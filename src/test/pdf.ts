/**
 * A red rectangle in JPEG 2000, as some scanners write it. sharp
 * cannot make one.
 */
const jpeg2000 =
  "/0//UQAvAAAAAAAYAAAAEAAAAAAAAAAAAAAAGAAAABAAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEBBQQEAAD/XAAjIncedup26na8bwBvAG7iZ0xnTGdkUANQA1BFV9JX0ldh/2QAEQABS2FrYWR1LXY1LjIuMf+QAAoAAAAAAC0AAf+Tx9gEBdnD8gIJ1s/sBgM3C4CAgICAgICAgICAgICAgP/Z"

type Stream = { dictionary: string; data: Buffer }

/**
 * A PDF of A4 pages: a title in a font that it does not contain, above a
 * scanned red picture that fills the bottom half.
 */
export function samplePdf(titles: string[]): Buffer {
  const objects: (string | Stream)[] = []
  const add = (object: string | Stream) => objects.push(object)
  const first = 5
  const kids = titles.map((_, index) => `${first + index * 2} 0 R`)
  add("<< /Type /Catalog /Pages 2 0 R >>")
  add(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${titles.length} >>`)
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
  add({
    dictionary:
      "/Type /XObject /Subtype /Image /Width 24 /Height 16 /Filter /JPXDecode",
    data: Buffer.from(jpeg2000, "base64"),
  })
  titles.forEach((title, index) => {
    const content = first + index * 2 + 1
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /Font << /F 3 0 R >> /XObject << /I 4 0 R >> >> >>`
    )
    add({
      dictionary: "",
      data: Buffer.from(
        `BT /F 48 Tf 40 700 Td (${title}) Tj ET q 595 0 0 421 0 0 cm /I Do Q`
      ),
    })
  })

  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")]
  const size = () => parts.reduce((sum, part) => sum + part.length, 0)
  const offsets = objects.map((object, index) => {
    const offset = size()
    parts.push(Buffer.from(`${index + 1} 0 obj\n`))
    if (typeof object === "string") parts.push(Buffer.from(object))
    else {
      const { dictionary, data } = object
      parts.push(
        Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`),
        data,
        Buffer.from("\nendstream")
      )
    }
    parts.push(Buffer.from("\nendobj\n"))
    return offset
  })
  const table = size()
  const rows = offsets.map(
    (offset) => `${String(offset).padStart(10, "0")} 00000 n \n`
  )
  const count = objects.length + 1
  parts.push(
    Buffer.from(
      `xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
    )
  )
  return Buffer.concat(parts)
}

/**
 * Writes a tar archive byte by byte, so a test can put in it what a normal
 * tar refuses to write: paths with `..`, absolute paths, links that point
 * outside the archive.
 */
export type TarEntry =
  | { type: "file"; name: string; content: string }
  | { type: "directory"; name: string }
  | { type: "symlink"; name: string; target: string }

function field(header: Buffer, offset: number, length: number, value: string) {
  header.write(value, offset, Math.min(Buffer.byteLength(value), length))
}

function octal(header: Buffer, offset: number, length: number, value: number) {
  field(
    header,
    offset,
    length,
    `${value.toString(8).padStart(length - 1, "0")}\0`
  )
}

export function tar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const content = Buffer.from(entry.type === "file" ? entry.content : "")
    const header = Buffer.alloc(512)
    field(header, 0, 100, entry.name)
    octal(header, 100, 8, entry.type === "file" ? 0o644 : 0o755)
    octal(header, 108, 8, 1000)
    octal(header, 116, 8, 1000)
    octal(header, 124, 12, content.length)
    octal(header, 136, 12, Math.floor(Date.now() / 1000))
    header.fill(" ", 148, 156)
    field(
      header,
      156,
      1,
      entry.type === "file" ? "0" : entry.type === "directory" ? "5" : "2"
    )
    if (entry.type === "symlink") field(header, 157, 100, entry.target)
    field(header, 257, 8, "ustar\u000000")
    let sum = 0
    for (const byte of header) sum += byte
    field(header, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `)
    blocks.push(header, content)
    const padding = (512 - (content.length % 512)) % 512
    blocks.push(Buffer.alloc(padding))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

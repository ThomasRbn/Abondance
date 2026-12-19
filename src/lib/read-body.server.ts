/**
 * Reads a request's body, or returns null as soon as it goes over the limit:
 * nobody can fill the memory, whatever size they announce.
 */
export async function readBody(
  request: Request,
  maxBytes: number
): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength
    if (size > maxBytes) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

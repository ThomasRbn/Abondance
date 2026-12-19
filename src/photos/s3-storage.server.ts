import { createHash } from "node:crypto"
import { AwsClient } from "aws4fetch"
import type { Storage } from "./storage.server"

export type S3Options = {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

/** No page should wait longer than that for a storage service. */
const timeout = 20_000

const entities: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&amp;": "&",
}

/** The texts of an XML element, in order. Enough for the answers of S3. */
function elements(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "g"))].map(
    ([, text = ""]) =>
      text.replace(
        /&(lt|gt|quot|apos|amp);/g,
        (entity) => entities[entity] ?? ""
      )
  )
}

/** Keeps files in a bucket of any S3-compatible service. */
export function createS3Storage(options: S3Options): Storage {
  const client = new AwsClient({
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
    region: options.region,
    service: "s3",
    retries: 2,
  })
  // The bucket goes in the path: unlike a subdomain, it works everywhere.
  const bucket = `${options.endpoint.replace(/\/+$/, "")}/${options.bucket}`
  const urlOf = (key: string) =>
    `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`

  async function send(
    method: string,
    url: string,
    init: RequestInit = {}
  ): Promise<Response> {
    const response = await client.fetch(url, {
      ...init,
      method,
      signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok && response.status !== 404) {
      const [code] = elements(await response.text(), "Code")
      throw new Error(
        `The S3 storage answered ${response.status}${code ? ` (${code})` : ""}`
      )
    }
    return response
  }

  /** A 404 without a missing file: the bucket itself is not there. */
  async function sendToBucket(
    method: string,
    url: string,
    init?: RequestInit
  ): Promise<Response> {
    const response = await send(method, url, init)
    if (!response.ok) throw new Error("The S3 bucket was not found")
    return response
  }

  return {
    async write(key, data) {
      const body = new Uint8Array(data)
      await sendToBucket("PUT", urlOf(key), {
        body,
        headers: {
          "Content-Type": "image/webp",
          // Lets the service refuse a photo damaged on the way.
          "X-Amz-Content-Sha256": createHash("sha256")
            .update(body)
            .digest("hex"),
        },
      })
    },

    async read(key) {
      const response = await send("GET", urlOf(key))
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
    },

    async delete(keys) {
      for (const key of keys) await send("DELETE", urlOf(key))
    },

    async list(folder) {
      const keys: string[] = []
      let next: string | undefined
      do {
        const query = new URLSearchParams({
          "list-type": "2",
          prefix: `${folder}/`,
          ...(next && { "continuation-token": next }),
        })
        const response = await sendToBucket("GET", `${bucket}?${query}`)
        const xml = await response.text()
        keys.push(...elements(xml, "Key"))
        next = elements(xml, "NextContinuationToken")[0]
      } while (next)
      return keys
    },
  }
}

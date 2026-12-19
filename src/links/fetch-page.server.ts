import { type LookupAddress, lookup } from "node:dns"
import { request as requestHttp } from "node:http"
import { request as requestHttps } from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"
import type { Readable } from "node:stream"
import { createBrotliDecompress, createGunzip } from "node:zlib"

export type PageError =
  /** Not a link to a web page. */
  | "INVALID"
  /** It leads to the household's own network. */
  | "BLOCKED"
  | "UNREACHABLE"
  /** The site answered, with a refusal or an error. */
  | "REFUSED"
  /** Not a web page, or one that is far too long. */
  | "NOT_A_PAGE"

export type PageResult =
  { ok: true; html: string; url: string } | { ok: false; error: PageError }

const maxBytes = 5 * 1024 * 1024
const maxRedirects = 5

/** Addresses that are not on the Internet, from the IANA registries. */
const internal = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  internal.addSubnet(address, prefix, "ipv4")
}
// Inside 2000::/3: some of them carry an IPv4 address.
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  internal.addSubnet(address, prefix, "ipv6")
}
const global6 = new BlockList()
global6.addSubnet("2000::", 3, "ipv6")

/** Whether an IP address is on the Internet, and not at home. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !internal.check(address, "ipv4")
    case 6:
      // Everything else is local, reserved, or an IPv4 address in disguise.
      return global6.check(address, "ipv6") && !internal.check(address, "ipv6")
    default:
      return false
  }
}

class PageFailure extends Error {
  readonly reason: PageError
  constructor(reason: PageError) {
    super(reason)
    this.reason = reason
  }
}

/** What tests replace: they have no Internet. */
export type Network = {
  isAllowed: (address: string) => boolean
  isAllowedPort: (port: string) => boolean
  resolve: (
    host: string,
    done: (error: Error | null, addresses: LookupAddress[]) => void
  ) => void
}

const internet: Network = {
  isAllowed: isPublicAddress,
  // Empty for the usual port of the protocol.
  isAllowedPort: (port) => port === "",
  resolve: (host, done) => lookup(host, { all: true }, done),
}

/**
 * Looks a name up, and refuses it if any of its addresses is internal. The
 * connection uses this very answer: a second one could be different.
 */
const safeLookup =
  ({ isAllowed, resolve }: Network): LookupFunction =>
  (host, options, callback) => {
    resolve(host, (error, addresses) => {
      const [first] = addresses ?? []
      if (error || !first) {
        callback(error ?? new PageFailure("UNREACHABLE"), "", 0)
      } else if (!addresses.every(({ address }) => isAllowed(address))) {
        callback(new PageFailure("BLOCKED"), "", 0)
      } else if (options.all) {
        callback(null, addresses)
      } else {
        callback(null, first.address, first.family)
      }
    })
  }

type Answer = {
  status: number
  location: string | undefined
  type: string
  body: () => Promise<Buffer>
}

async function readLimited(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > maxBytes) throw new PageFailure("NOT_A_PAGE")
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

function get(url: URL, network: Network, signal: AbortSignal): Promise<Answer> {
  const request = url.protocol === "https:" ? requestHttps : requestHttp
  return new Promise((resolve, reject) => {
    request(
      url,
      {
        // A connection of its own, always checked, and never kept.
        agent: false,
        lookup: safeLookup(network),
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; RecipeImport/1.0)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "fr,en;q=0.8",
          "Accept-Encoding": "gzip, br",
        },
      },
      (response) => {
        const { headers, statusCode = 0 } = response
        resolve({
          status: statusCode,
          location: headers.location,
          type: headers["content-type"] ?? "",
          body: async () => {
            const encoding = headers["content-encoding"]?.trim().toLowerCase()
            const decoder =
              encoding === "gzip" || encoding === "x-gzip"
                ? createGunzip()
                : encoding === "br"
                  ? createBrotliDecompress()
                  : null
            // The limit is on what comes out: a small file can hide a huge one.
            if (!decoder) return readLimited(response)
            response.on("error", (error) => decoder.destroy(error))
            return readLimited(response.pipe(decoder))
          },
        })
        // Nobody may be reading yet.
        response.on("error", () => {})
      }
    )
      .on("error", reject)
      .end()
  })
}

/** The text of a page, in the encoding that it announces. */
function decode(bytes: Buffer, type: string): string {
  const inPage = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(
    bytes.subarray(0, 2048).toString("latin1")
  )
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type) ?? inPage
  try {
    return new TextDecoder(charset?.[1] ?? "utf-8").decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

function checkUrl(url: URL, { isAllowed, isAllowedPort }: Network) {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new PageFailure("INVALID")
  }
  if (url.username || url.password) throw new PageFailure("INVALID")
  if (!isAllowedPort(url.port)) throw new PageFailure("BLOCKED")
  // An address is never looked up. "2130706433" is already "127.0.0.1" here.
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (isIP(host) && !isAllowed(host)) throw new PageFailure("BLOCKED")
}

/**
 * Downloads a web page that someone gave the address of, without ever reaching
 * the server itself or the network it is on, even through a redirect.
 */
export async function fetchPage(
  link: string,
  network = internet,
  timeout = 15_000
): Promise<PageResult> {
  const given = URL.canParse(link) ? new URL(link) : null
  if (!given) return { ok: false, error: "INVALID" }
  let url = given
  // However many redirects, and however slowly the page comes.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      checkUrl(url, network)
      const answer = await get(url, network, controller.signal)
      if (answer.status >= 300 && answer.status < 400 && answer.location) {
        if (!URL.canParse(answer.location, url.href)) break
        url = new URL(answer.location, url.href)
        continue
      }
      if (answer.status !== 200) return { ok: false, error: "REFUSED" }
      if (!/^\s*(?:text\/html|application\/xhtml\+xml)/i.test(answer.type)) {
        return { ok: false, error: "NOT_A_PAGE" }
      }
      const html = decode(await answer.body(), answer.type)
      return { ok: true, html, url: url.href }
    }
    return { ok: false, error: "REFUSED" }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof PageFailure ? error.reason : "UNREACHABLE",
    }
  } finally {
    clearTimeout(timer)
    // Also drops what is left of an answer that was not read.
    controller.abort()
  }
}

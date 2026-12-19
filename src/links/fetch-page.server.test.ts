import { createServer, type RequestListener } from "node:http"
import { gzipSync } from "node:zlib"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { fetchPage, isPublicAddress, type Network } from "./fetch-page.server"

describe("isPublicAddress", () => {
  it.each([
    "93.184.215.14",
    "172.15.0.1",
    "172.32.0.1",
    "100.63.0.1",
    "2606:2800:21f:cb07:6820:80da:af6b:8b2c",
  ])("accepts %s", (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })

  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:192.168.1.1",
    "::ffff:93.184.215.14",
    "64:ff9b::a00:1",
    "fe80::1",
    "fd00::1",
    "ff02::1",
    "2002:c0a8:101::1",
    "2001:db8::1",
    "example.com",
    "",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false)
  })
})

describe("fetchPage", () => {
  let answer: RequestListener
  let requests = 0
  let port = 0
  const server = createServer((request, response) => {
    requests++
    answer(request, response)
  })
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    if (!address || typeof address === "string") throw new Error("no port")
    port = address.port
  })
  afterAll(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  beforeEach(() => {
    requests = 0
    answer = (_, response) =>
      response
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end("<p>Crème</p>")
  })

  const names: Record<string, string[]> = {
    "site.test": ["127.0.0.1"],
    "home.test": ["192.168.1.10"],
    "mixed.test": ["127.0.0.1", "192.168.1.10"],
  }
  /** The test server plays the part of the Internet. */
  const network: Network = {
    isAllowed: (address) => address === "127.0.0.1" || isPublicAddress(address),
    isAllowedPort: (asked) => asked === String(port) || asked === "",
    resolve: (host, done) => {
      const found = names[host]
      if (!found) return done(new Error("ENOTFOUND"), [])
      done(
        null,
        found.map((address) => ({ address, family: 4 }))
      )
    },
  }
  const site = (path = "/") => `http://site.test:${port}${path}`
  const read = (link: string, timeout?: number) =>
    fetchPage(link, network, timeout)

  it("downloads a page", async () => {
    expect(await read(site("/recipe"))).toEqual({
      ok: true,
      html: "<p>Crème</p>",
      url: site("/recipe"),
    })
  })

  it("follows redirects, and says where they led", async () => {
    answer = (request, response) =>
      request.url === "/short"
        ? response.writeHead(302, { Location: "/long" }).end()
        : response
            .writeHead(200, { "Content-Type": "text/html" })
            .end("<p>Here</p>")
    expect(await read(site("/short"))).toMatchObject({
      ok: true,
      url: site("/long"),
    })
  })

  it("gives up on endless redirects", async () => {
    answer = (_, response) => response.writeHead(302, { Location: "/" }).end()
    expect(await read(site())).toEqual({ ok: false, error: "REFUSED" })
    expect(requests).toBe(6)
  })

  it.each([
    "http://192.168.1.10/",
    "http://home.test/",
    "http://[::1]/",
    "http://3232235786/",
    "http://site.test:5432/",
  ])("never follows a redirect to %s", async (location) => {
    answer = (_, response) =>
      response.writeHead(302, { Location: location }).end()
    expect(await read(site())).toEqual({ ok: false, error: "BLOCKED" })
    expect(requests).toBe(1)
  })

  it("refuses a redirect to a file", async () => {
    answer = (_, response) =>
      response.writeHead(302, { Location: "file:///etc/passwd" }).end()
    expect(await read(site())).toEqual({ ok: false, error: "INVALID" })
  })

  it("refuses a name with a single internal address", async () => {
    expect(await read(`http://mixed.test:${port}/`)).toEqual({
      ok: false,
      error: "BLOCKED",
    })
    expect(requests).toBe(0)
  })

  it.each([
    () => `http://127.0.0.1:${port}/`,
    () => "http://127.0.0.1/",
    () => "http://localhost/",
    () => "http://2130706433/",
    () => "http://[::ffff:7f00:1]/",
    () => "http://example.com:8080/",
  ])("blocks the server itself by default (%#)", async (link) => {
    expect(await fetchPage(link())).toEqual({ ok: false, error: "BLOCKED" })
    expect(requests).toBe(0)
  })

  it.each(["", "recipe", "ftp://site.test/", "http://user:pass@site.test/"])(
    "refuses %j, which is not the link of a page",
    async (link) => {
      expect(await read(link)).toEqual({ ok: false, error: "INVALID" })
    }
  )

  it("says when the site does not answer", async () => {
    expect(await read("http://unknown.test/")).toEqual({
      ok: false,
      error: "UNREACHABLE",
    })
    answer = () => {}
    expect(await read(site(), 100)).toEqual({ ok: false, error: "UNREACHABLE" })
    // Or stops in the middle.
    answer = (_, response) =>
      response.writeHead(200, { "Content-Type": "text/html" }).write("<p>")
    expect(await read(site(), 100)).toEqual({ ok: false, error: "UNREACHABLE" })
  })

  it("says when the site refuses", async () => {
    answer = (_, response) => response.writeHead(403).end()
    expect(await read(site())).toEqual({ ok: false, error: "REFUSED" })
  })

  it("refuses what is not a web page", async () => {
    answer = (_, response) =>
      response.writeHead(200, { "Content-Type": "application/pdf" }).end("%PDF")
    expect(await read(site())).toEqual({ ok: false, error: "NOT_A_PAGE" })
  })

  it("refuses a huge page, even when it is small once compressed", async () => {
    const huge = Buffer.alloc(6 * 1024 * 1024, " ")
    answer = (_, response) =>
      response.writeHead(200, { "Content-Type": "text/html" }).end(huge)
    expect(await read(site())).toEqual({ ok: false, error: "NOT_A_PAGE" })
    answer = (_, response) =>
      response
        .writeHead(200, {
          "Content-Type": "text/html",
          "Content-Encoding": "gzip",
        })
        .end(gzipSync(huge))
    expect(await read(site())).toEqual({ ok: false, error: "NOT_A_PAGE" })
  })

  it("reads compressed pages and old encodings", async () => {
    answer = (_, response) =>
      response
        .writeHead(200, {
          "Content-Type": "text/html",
          "Content-Encoding": "gzip",
        })
        .end(
          gzipSync(
            Buffer.from('<meta charset="iso-8859-1"><p>Crème</p>', "latin1")
          )
        )
    expect(await read(site())).toMatchObject({
      ok: true,
      html: expect.stringContaining("Crème"),
    })
  })
})

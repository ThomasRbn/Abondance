import { readdirSync } from "node:fs"
import { request } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createAuth } from "@/auth/auth.server"
import { setupFirstAccount } from "@/auth/auth.service"
import { createDb } from "@/db/client"
import { session } from "@/db/schema"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { type RunningServer, startServer } from "./harness"

const TEST_AUTH_SECRET = "h".repeat(40)

/** Sends a request exactly as written: fetch would clean up `..` in paths. */
function rawGet(base: string, path: string) {
  const { hostname, port } = new URL(base)
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ hostname, port, path, method: "GET" }, (res) => {
      let body = ""
      res.on("data", (chunk) => {
        body += chunk
      })
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on("error", reject)
    req.end()
  })
}

const htmlLang = (html: string) => /<html[^>]* lang="([^"]+)"/.exec(html)?.[1]

function cookiePairFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .filter(Boolean)
    .join("; ")
}

describe.skipIf(!testDatabaseUrl)("production server", () => {
  let server: RunningServer
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let authCookie = ""

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    server = await startServer({
      DATABASE_URL: database.url,
      AUTH_SECRET: TEST_AUTH_SECRET,
      APP_VERSION: "sha-test123",
      APP_COMMIT: "test123",
      APP_BUILT_AT: "2026-12-18T00:00:00Z",
    })
  })

  afterAll(async () => {
    await server?.stop()
    await database?.drop()
  })

  const get = (path: string, init?: RequestInit) =>
    fetch(new URL(path, server.url), init)

  const authedHeaders = (extra?: Record<string, string>) => {
    const cookie = extra?.Cookie ? `${authCookie}; ${extra.Cookie}` : authCookie
    return { ...extra, Cookie: cookie }
  }

  describe("health check", () => {
    it("reports the version and a working database", async () => {
      const response = await get("/api/health")
      expect(response.status).toBe(200)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(response.headers.get("content-type")).toMatch(/application\/json/)
      expect(await response.json()).toEqual({
        status: "ok",
        database: "ok",
        version: "sha-test123",
        commit: "test123",
        builtAt: "2026-12-18T00:00:00Z",
      })
    })

    it("ignores the query string and language", async () => {
      const response = await get("/api/health?x=1", {
        headers: { "Accept-Language": "en", Cookie: "PARAGLIDE_LOCALE=en" },
      })
      expect(response.status).toBe(200)
    })

    it("only runs the check for GET", async () => {
      for (const method of ["POST", "PUT", "DELETE"]) {
        const response = await get("/api/health", { method })
        expect(response.headers.get("content-type")).not.toMatch(/json/)
      }
    })

    // macOS queues at most 128 new connections, so stay below that.
    it("answers many requests at once", async () => {
      const responses = await Promise.all(
        Array.from({ length: 100 }, () => get("/api/health"))
      )
      expect(responses.map((r) => r.status)).toEqual(
        Array.from({ length: 100 }, () => 200)
      )
    })
  })

  describe("access control before first account", () => {
    it("redirects / and /settings to /setup without leaking household data", async () => {
      for (const path of ["/", "/settings"]) {
        const response = await get(path, { redirect: "manual" })
        expect([302, 307]).toContain(response.status)
        expect(response.headers.get("location")).toMatch(/\/setup$/)
        const body = await response.text()
        expect(body).not.toContain("Pays ou région")
        expect(body).not.toContain("sha-test123")
      }
    })

    it("renders /setup before any account exists", async () => {
      const response = await get("/setup")
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain("Créer le premier compte")
      expect(html).not.toContain("Pays ou région")
    })
  })

  describe("pages with an account", () => {
    beforeAll(async () => {
      const { db, pool } = createDb(database.url)
      try {
        const auth = createAuth(db, TEST_AUTH_SECRET)
        const created = await setupFirstAccount(db, auth, {
          username: "thomas",
          password: "test-password-123",
          language: "fr",
        })
        authCookie = cookiePairFrom(created.headers)
      } finally {
        await pool.end()
      }
    })

    it("redirects unauthenticated visitors on /, /settings, and /setup to /sign-in", async () => {
      for (const path of ["/", "/settings", "/setup"]) {
        const response = await get(path, { redirect: "manual" })
        expect([302, 307]).toContain(response.status)
        expect(response.headers.get("location")).toMatch(/\/sign-in$/)
        const body = await response.text()
        expect(body).not.toContain("Pays ou région")
        expect(body).not.toContain("sha-test123")
      }
    })

    it("sends a renewed cookie when the session is extended", async () => {
      const unchanged = await get("/", { headers: authedHeaders() })
      expect(unchanged.headers.getSetCookie()).toEqual([])

      const { db, pool } = createDb(database.url)
      try {
        await db
          .update(session)
          .set({ expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000) })
      } finally {
        await pool.end()
      }
      const response = await get("/", {
        headers: authedHeaders({ "X-Forwarded-Proto": "https" }),
      })
      expect(response.status).toBe(200)
      const cookies = response.headers
        .getSetCookie()
        .filter((cookie) => cookie.startsWith("abondance.session_token="))
      expect(cookies).toHaveLength(1)
      expect(cookies[0]).toMatch(/Max-Age=2592000/)
      expect(cookies[0]).toMatch(/HttpOnly/)
      expect(cookies[0]).toMatch(/Secure/)

      const renewed = await get("/", {
        headers: { Cookie: cookies[0]?.split(";")[0] ?? "" },
      })
      expect(renewed.status).toBe(200)
    })

    it("rejects forged session cookies on protected routes", async () => {
      const response = await get("/settings", {
        redirect: "manual",
        headers: { Cookie: "abondance.session_token=forged.invalid.token" },
      })
      expect([302, 307]).toContain(response.status)
      expect(response.headers.get("location")).toMatch(/\/sign-in$/)
    })

    it("applied the migrations on startup and renders settings when signed in", async () => {
      const response = await get("/settings", { headers: authedHeaders() })
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain("Pays ou région")
      expect(html).toContain("France")
      expect(html).toContain("À propos")
      expect(html).toContain("sha-test123")
      expect(html).toContain("test123")
      expect(html).toContain("thomas")
    })

    it("shows the About section in English when requested", async () => {
      const response = await get("/settings", {
        headers: authedHeaders({ Cookie: "PARAGLIDE_LOCALE=en" }),
      })
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain("About")
      expect(html).toContain("sha-test123")
      expect(html).toContain("test123")
    })

    it("renders the home page in French by default when signed in", async () => {
      const response = await get("/", { headers: authedHeaders() })
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toMatch(/text\/html/)
      expect(htmlLang(await response.text())).toBe("fr")
    })

    it.each([
      ["en", "en"],
      ["en-US,en;q=0.9", "en"],
      ["en-GB", "en"],
      ["fr-CA,en;q=0.5", "fr"],
      ["de-DE,de;q=0.9", "fr"],
      ["de,en;q=0.8", "en"],
      ["*", "fr"],
      ["", "fr"],
      ["!!!garbage;;q=x", "fr"],
    ])("follows Accept-Language %j", async (header, expected) => {
      const response = await get("/sign-in", {
        headers: { "Accept-Language": header },
      })
      expect(response.status).toBe(200)
      expect(htmlLang(await response.text())).toBe(expected)
    })

    it("prefers the chosen language over the browser's", async () => {
      const response = await get("/settings", {
        headers: authedHeaders({
          "Accept-Language": "fr",
          Cookie: "PARAGLIDE_LOCALE=en",
        }),
      })
      const html = await response.text()
      expect(htmlLang(html)).toBe("en")
      expect(html).toContain("Country or region")
    })

    it.each([
      "PARAGLIDE_LOCALE=de",
      "PARAGLIDE_LOCALE=",
      "PARAGLIDE_LOCALE=en%00",
      "PARAGLIDE_LOCALE=<script>",
      `PARAGLIDE_LOCALE=${"e".repeat(4000)}`,
    ])("ignores a bad language cookie: %s", async (cookie) => {
      const response = await get("/sign-in", { headers: { Cookie: cookie } })
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(htmlLang(html)).toBe("fr")
      expect(html).not.toContain('<script>"')
    })

    it("answers an unknown page with a 404 in the right language", async () => {
      const response = await get("/no-such-page", {
        headers: { Cookie: "PARAGLIDE_LOCALE=en" },
      })
      expect(response.status).toBe(404)
      expect(await response.text()).toContain("Page not found")
    })

    it.each([
      "/recipes/00000000-0000-4000-8000-000000000000",
      "/recipes/not-an-id",
      "/recipes/'%3Bdrop%20table%20recipe",
      "/recipes/not-an-id/edit",
      "/ingredients/00000000-0000-4000-8000-000000000000",
      "/ingredients/not-an-id",
    ])("answers an unknown address with a 404: %s", async (path) => {
      const response = await get(path, { headers: authedHeaders() })
      expect(response.status).toBe(404)
      expect(await response.text()).toContain("Page introuvable")
    })

    it("does not reflect a hostile path into the page", async () => {
      const response = await get("/%3Cscript%3Ealert(1)%3C%2Fscript%3E")
      expect(response.status).toBe(404)
      expect(await response.text()).not.toContain("<script>alert(1)")
    })

    it("survives a very long URL", async () => {
      const response = await get(`/${"a".repeat(8000)}`)
      expect([404, 414, 431]).toContain(response.status)
    })
  })

  describe("static files", () => {
    const assets = readdirSync("dist/client/assets")
    const script = assets.find((name) => name.endsWith(".js"))

    it("caches hashed assets forever", async () => {
      const response = await get(`/assets/${script}`)
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toMatch(/javascript/)
      expect(response.headers.get("cache-control")).toMatch(/immutable/)
      expect(response.headers.get("cache-control")).toMatch(/max-age=31536000/)
    })

    it("serves fonts and styles with their type", async () => {
      const font = assets.find((name) => name.endsWith(".woff2"))
      const style = assets.find((name) => name.endsWith(".css"))
      expect(
        (await get(`/assets/${font}`)).headers.get("content-type")
      ).toMatch(/font\/woff2/)
      expect(
        (await get(`/assets/${style}`)).headers.get("content-type")
      ).toMatch(/text\/css/)
    })

    it("does not cache other public files forever", async () => {
      const response = await get("/robots.txt")
      expect(response.status).toBe(200)
      expect(response.headers.get("cache-control") ?? "").not.toMatch(
        /immutable/
      )
    })

    it("answers a missing asset with a 404, not a page", async () => {
      const response = await get("/assets/missing-0000.js")
      expect(response.status).toBe(404)
    })

    it.each([
      "/assets/../../package.json",
      "/assets/%2e%2e/%2e%2e/package.json",
      "/assets/..%2f..%2fpackage.json",
      "/..%2f..%2f.env",
      "/../server/server.js",
      "/assets/%2e%2e%2f%2e%2e%2fscripts/start.ts",
      "/assets/....//....//package.json",
    ])("never serves files outside the public folder: %s", async (path) => {
      const response = await rawGet(server.url, path)
      expect(response.body).not.toContain('"devDependencies"')
      expect(response.body).not.toContain("staticMiddleware")
      expect(response.body).not.toContain("DATABASE_URL=")
    })
  })
})

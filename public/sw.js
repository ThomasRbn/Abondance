// Keeps the shopping list page on the device, so that it opens without a
// network. What it shows is up to date when there is one: the network always
// comes first. What people check off is in src/shopping/saved-list.ts.

const cacheName = "abondance"
const listPath = "/shopping"

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim())
)

// One after the other: someone may sign out while the page is being saved.
let last = Promise.resolve()
self.addEventListener("message", (event) => {
  const task = { save, forget }[event.data]
  if (!task) return
  last = last.then(task).catch((error) => console.warn(error))
  event.waitUntil(last)
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== "GET" || origin !== self.location.origin) return
  if (request.mode === "navigate") {
    // Downloads and images are not pages.
    if (!pathname.startsWith("/api/")) {
      event.respondWith(openPage(request, pathname === listPath))
    }
  } else if (pathname.startsWith("/assets/")) {
    event.respondWith(openAsset(request))
  }
})

async function openPage(request, isList) {
  const online = fetch(request)
  const answer = await Promise.race([
    online.catch(() => null),
    // Poor reception: better the saved list than a blank page.
    new Promise((resolve) => setTimeout(resolve, isList ? 4000 : 10_000, null)),
  ])
  // A proxy answers these when the server is down.
  if (answer && answer.status < 502) return answer
  const saved = await caches.match(listPath, { cacheName })
  if (!saved) return online
  return isList ? saved : Response.redirect(listPath)
}

/** Their names change with their content: a saved one is always right. */
async function openAsset(request) {
  const saved = await caches.match(request.url, { cacheName })
  return saved ?? fetch(request)
}

async function save() {
  const response = await fetch(listPath, {
    headers: { accept: "text/html" },
    cache: "no-store",
  })
  // To the sign-in page.
  if (response.redirected) return forget()
  if (!response.ok) return
  const page = await response.text()
  const cache = await caches.open(cacheName)
  const files = assetsIn(page, response.url)
  await add(cache, files)
  // The fonts.
  for (const url of files.filter((url) => url.endsWith(".css"))) {
    const style = await cache.match(url)
    const fonts = assetsIn(await style.text(), url)
    await add(cache, fonts)
    files.push(...fonts)
  }
  // Only once all its files are there. The page can tell that it was saved.
  await cache.put(
    listPath,
    new Response(page.replace("<html", "<html data-saved"), {
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  )
  const kept = new Set([...files, new URL(listPath, response.url).href])
  for (const { url } of await cache.keys()) {
    if (!kept.has(url)) await cache.delete(url)
  }
}

const forget = () => caches.delete(cacheName)

/** The built files that a page or a style sheet needs. */
const assetsIn = (text, base) => [
  ...new Set(
    (text.match(/\/assets\/[\w./~-]+\.(?:js|css|woff2)/g) ?? []).map(
      (path) => new URL(path, base).href
    )
  ),
]

async function add(cache, urls) {
  const missing = []
  for (const url of urls) if (!(await cache.match(url))) missing.push(url)
  await cache.addAll(missing)
}

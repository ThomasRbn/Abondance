import handler from "@tanstack/react-start/server-entry"
import { resolveAuthSecret } from "./auth/secret.server"
import { getDb } from "./db/index.server"
import { readEnv } from "./env"
import { linkUnlinkedLines } from "./ingredients/ingredients.server"
import { getJobs, stopJobs } from "./jobs/index.server"
import { paraglideMiddleware } from "./paraglide/server.js"
import { reportPhotos } from "./photos/photos.server"
import { getStorage } from "./photos/storage.server"

// Fail at startup, with a clear message, rather than on the first request.
const { APP_ROLE } = readEnv()
resolveAuthSecret()
if (APP_ROLE !== "worker") {
  await linkUnlinkedLines(getDb())
  // In the background: a slow storage service must not hold up the app.
  void reportPhotos(getDb(), getStorage())
}
// Goes on with the imports that were waiting.
await getJobs()

export default {
  fetch(request: Request): Promise<Response> {
    // Pass the original request on: TanStack Router reads the URL itself.
    return paraglideMiddleware(request, () => handler.fetch(request))
  },
  stop: stopJobs,
}

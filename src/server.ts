import handler from "@tanstack/react-start/server-entry"
import { resolveAuthSecret } from "./auth/secret.server"
import { getDb } from "./db/index.server"
import { readEnv } from "./env"
import { linkUnlinkedLines } from "./ingredients/ingredients.server"
import { paraglideMiddleware } from "./paraglide/server.js"

// Fail at startup, with a clear message, rather than on the first request.
readEnv()
resolveAuthSecret()
await linkUnlinkedLines(getDb())

export default {
  fetch(request: Request): Promise<Response> {
    // Pass the original request on: TanStack Router reads the URL itself.
    return paraglideMiddleware(request, () => handler.fetch(request))
  },
}

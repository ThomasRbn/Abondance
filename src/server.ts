import handler from "@tanstack/react-start/server-entry"
import { readEnv } from "./env"
import { paraglideMiddleware } from "./paraglide/server.js"

// Fail at startup, with a clear message, rather than on the first request.
readEnv()

export default {
  fetch(request: Request): Promise<Response> {
    // Pass the original request on: TanStack Router reads the URL itself.
    return paraglideMiddleware(request, () => handler.fetch(request))
  },
}

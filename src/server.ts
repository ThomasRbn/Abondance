import handler from "@tanstack/react-start/server-entry"
import { paraglideMiddleware } from "./paraglide/server.js"

export default {
  fetch(request: Request): Promise<Response> {
    // Pass the original request on: TanStack Router reads the URL itself.
    return paraglideMiddleware(request, () => handler.fetch(request))
  },
}

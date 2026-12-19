import { getRequestHeaders } from "@tanstack/react-start/server"
import { getAuth } from "./auth.server"
import { getSessionWithHeaders, type SessionUser } from "./auth.service"
import { applyAuthCookies } from "./cookies.server"

/** The signed-in user, if any. Passes a renewed session cookie on to the browser. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const requestHeaders = getRequestHeaders()
  const session = await getSessionWithHeaders(getAuth(), requestHeaders)
  if (!session) return null
  applyAuthCookies(session.headers, requestHeaders)
  return session.user
}

/**
 * Throws a 401 Response if the caller has no active session.
 * Every server function that reads or mutates household data must call this.
 */
export async function requireCurrentSession(): Promise<SessionUser> {
  const user = await getCurrentUser()
  if (!user) {
    throw new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    })
  }
  return user
}

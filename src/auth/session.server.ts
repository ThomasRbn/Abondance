import { getRequestHeaders } from "@tanstack/react-start/server"
import { getAuth } from "./auth.server"
import { getSessionUser, type SessionUser } from "./auth.service"

/**
 * Throws a 401 Response if the caller has no active session.
 * Every server function that reads or mutates household data must call this.
 */
export async function requireCurrentSession(): Promise<SessionUser> {
  const user = await getSessionUser(getAuth(), getRequestHeaders())
  if (!user) {
    throw new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    })
  }
  return user
}

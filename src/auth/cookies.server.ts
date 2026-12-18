import { setCookie } from "@tanstack/react-start/server"
import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies"
import {
  cookieMaxAge,
  cookieName as paraglideCookieName,
} from "@/paraglide/runtime"
import { SESSION_COOKIE_NAME } from "./auth.server"

/**
 * Determines whether cookies should be marked Secure for the current request:
 * true behind an HTTPS reverse proxy (Caddy sends X-Forwarded-Proto: https)
 * or when APP_URL is explicitly configured with https://.
 */
export function isHttpsRequest(
  requestHeaders: Headers,
  env: Record<string, string | undefined> = process.env
): boolean {
  const forwarded = requestHeaders
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase()
  if (forwarded === "https") return true
  if (forwarded === "http") return false
  return env.APP_URL?.trim().toLowerCase().startsWith("https://") ?? false
}

/**
 * Copies Set-Cookie headers produced by Better Auth onto the current TanStack
 * Start response, enforcing HttpOnly, SameSite=Lax, Path=/, and Secure on HTTPS.
 */
export function applyAuthCookies(
  betterAuthHeaders: Headers,
  requestHeaders: Headers,
  env: Record<string, string | undefined> = process.env
) {
  const rawHeaders = betterAuthHeaders.getSetCookie()
  if (rawHeaders.length === 0) return

  const secure = isHttpsRequest(requestHeaders, env)

  for (const header of rawHeaders) {
    const parsed = parseSetCookieHeader(header)
    for (const [name, attrs] of parsed) {
      if (!name) continue
      const options = toCookieOptions(attrs)
      setCookie(name, attrs.value, {
        ...options,
        httpOnly: true,
        sameSite: options.sameSite ?? "lax",
        path: options.path ?? "/",
        secure,
      })
    }
  }
}

/** Clears the Better Auth session cookie on the current response. */
export function clearSessionCookie(
  requestHeaders: Headers,
  env: Record<string, string | undefined> = process.env
) {
  setCookie(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    secure: isHttpsRequest(requestHeaders, env),
  })
}

/**
 * Sets Paraglide's language cookie on the HTTP response so the next request
 * renders directly in the user's saved language. Kept readable by client JS
 * so Paraglide's runtime sees it immediately.
 */
export function applyLocaleCookie(
  locale: string,
  requestHeaders: Headers,
  env: Record<string, string | undefined> = process.env
) {
  setCookie(paraglideCookieName, locale, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: cookieMaxAge,
    secure: isHttpsRequest(requestHeaders, env),
  })
}

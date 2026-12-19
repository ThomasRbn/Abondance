import { APIError } from "better-auth/api"
import { asc, count, eq, sql } from "drizzle-orm"
import type { Database } from "@/db/client"
import { session, user } from "@/db/schema"
import { isLocale } from "@/lib/locale"
import type { Locale } from "@/paraglide/runtime"
import { createAttemptLimiter } from "./attempt-limiter"
import {
  type AuthErrorCode,
  normalizeUsername,
  syntheticEmail,
} from "./auth.schema"
import type { AuthInstance } from "./auth.server"

// PostgreSQL advisory lock key serializing first-account setup and account deletion.
const HOUSEHOLD_ACCOUNT_LOCK_KEY = 4_201_007

// Per-database in-process queue so concurrent first-setup bursts never occupy
// every pool connection waiting on pg_advisory_xact_lock while signUpEmail needs one.
const setupQueues = new WeakMap<Database, Promise<void>>()

async function serializeSetup<T>(
  db: Database,
  fn: () => Promise<T>
): Promise<T> {
  const previous = setupQueues.get(db) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => current)
  setupQueues.set(db, tail)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (setupQueues.get(db) === tail) {
      setupQueues.delete(db)
    }
  }
}

// Better Auth only rate-limits its own HTTP endpoints, which we do not expose.
const passwordAttempts = createAttemptLimiter()

function isWrongPassword(error: unknown): boolean {
  return (
    error instanceof AuthServiceError &&
    (error.code === "INVALID_CREDENTIALS" ||
      error.code === "WRONG_CURRENT_PASSWORD")
  )
}

async function limitPasswordAttempts<T>(
  key: string,
  attempt: () => Promise<T>
): Promise<T> {
  const reserved = passwordAttempts.reserve(key)
  if (!reserved) throw new AuthServiceError("TOO_MANY_ATTEMPTS")
  try {
    const result = await attempt()
    reserved.succeed()
    return result
  } catch (error) {
    // A database outage is not a wrong guess.
    if (!isWrongPassword(error)) reserved.cancel()
    throw error
  }
}

export interface SessionUser {
  id: string
  username: string
  language: Locale | null
}

export interface HouseholdAccount {
  id: string
  username: string
  language: Locale | null
  createdAt: string
}

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode

  constructor(code: AuthErrorCode, message?: string) {
    super(message ?? code)
    this.name = "AuthServiceError"
    this.code = code
  }
}

function toLocale(value: string | null | undefined): Locale | null {
  return value && isLocale(value) ? value : null
}

function displayNameOf(row: {
  username?: string | null | undefined
  displayUsername?: string | null | undefined
  name?: string | null | undefined
}): string {
  return row.displayUsername || row.username || row.name || ""
}

export async function hasAnyAccount(db: Database): Promise<boolean> {
  const [row] = await db.select({ total: count() }).from(user)
  return (row?.total ?? 0) > 0
}

/**
 * Reads the session. Once a day, Better Auth also extends it: the returned
 * headers then hold the renewed cookie, which must reach the browser.
 */
export async function getSessionWithHeaders(
  auth: AuthInstance,
  requestHeaders: Headers
): Promise<{ user: SessionUser; headers: Headers } | null> {
  const { response, headers } = await auth.api.getSession({
    headers: requestHeaders,
    returnHeaders: true,
  })
  if (!response?.user) return null
  return {
    user: {
      id: response.user.id,
      username: displayNameOf(response.user),
      language: toLocale(response.user.language),
    },
    headers,
  }
}

export async function getSessionUser(
  auth: AuthInstance,
  headers: Headers
): Promise<SessionUser | null> {
  return (await getSessionWithHeaders(auth, headers))?.user ?? null
}

/**
 * Creates the very first household account when the database has no users yet.
 * Guarded by a PostgreSQL advisory lock so concurrent first-run requests cannot
 * create two accounts.
 */
export async function setupFirstAccount(
  db: Database,
  auth: AuthInstance,
  input: { username: string; password: string; language?: Locale }
): Promise<{ user: SessionUser; headers: Headers }> {
  const displayUsername = input.username.trim()
  const normalized = normalizeUsername(displayUsername)
  const email = syntheticEmail(normalized)

  return serializeSetup(db, () =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${HOUSEHOLD_ACCOUNT_LOCK_KEY})`
      )

      const [row] = await tx.select({ total: count() }).from(user)
      if ((row?.total ?? 0) > 0) {
        throw new AuthServiceError("SETUP_ALREADY_COMPLETED")
      }

      const { response, headers } = await auth.api.signUpEmail({
        returnHeaders: true,
        body: {
          name: displayUsername,
          username: displayUsername,
          email,
          password: input.password,
          language: input.language,
        },
      })

      return {
        user: {
          id: response.user.id,
          username: displayNameOf(response.user),
          language: toLocale(response.user.language),
        },
        headers,
      }
    })
  )
}

export function signInWithUsername(
  db: Database,
  auth: AuthInstance,
  input: { username: string; password: string }
): Promise<{ user: SessionUser; headers: Headers }> {
  return limitPasswordAttempts(
    `sign-in:${normalizeUsername(input.username)}`,
    () => verifySignIn(db, auth, input)
  )
}

async function verifySignIn(
  db: Database,
  auth: AuthInstance,
  input: { username: string; password: string }
): Promise<{ user: SessionUser; headers: Headers }> {
  try {
    const { response, headers } = await auth.api.signInUsername({
      returnHeaders: true,
      body: {
        username: normalizeUsername(input.username),
        password: input.password,
      },
    })

    const [row] = await db
      .select({ language: user.language })
      .from(user)
      .where(eq(user.id, response.user.id))

    return {
      user: {
        id: response.user.id,
        username: displayNameOf(response.user),
        language: toLocale(row?.language),
      },
      headers,
    }
  } catch (error) {
    if (error instanceof APIError) {
      throw new AuthServiceError("INVALID_CREDENTIALS")
    }
    throw error
  }
}

export async function signOutSession(
  auth: AuthInstance,
  headers: Headers
): Promise<Headers> {
  try {
    const result = await auth.api.signOut({
      headers,
      returnHeaders: true,
    })
    return result.headers
  } catch {
    return new Headers()
  }
}

export async function listHouseholdAccounts(
  db: Database
): Promise<HouseholdAccount[]> {
  const rows = await db
    .select({
      id: user.id,
      username: user.username,
      displayUsername: user.displayUsername,
      language: user.language,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(asc(user.createdAt), asc(user.username))

  return rows.map((row) => ({
    id: row.id,
    username: displayNameOf(row),
    language: toLocale(row.language),
    createdAt: row.createdAt.toISOString(),
  }))
}

/**
 * Adds a new member account to the household without affecting the caller's
 * session. Deletes the throwaway session Better Auth creates on sign-up.
 */
export async function createHouseholdAccount(
  db: Database,
  auth: AuthInstance,
  input: { username: string; password: string; language?: Locale }
): Promise<HouseholdAccount> {
  const displayUsername = input.username.trim()
  const normalized = normalizeUsername(displayUsername)
  const email = syntheticEmail(normalized)

  try {
    const response = await auth.api.signUpEmail({
      body: {
        name: displayUsername,
        username: displayUsername,
        email,
        password: input.password,
        language: input.language,
      },
    })

    if (response.token) {
      await db.delete(session).where(eq(session.token, response.token))
    } else {
      await db.delete(session).where(eq(session.userId, response.user.id))
    }

    return {
      id: response.user.id,
      username: displayNameOf(response.user),
      language: toLocale(response.user.language),
      createdAt: response.user.createdAt.toISOString(),
    }
  } catch (error) {
    if (isUsernameTakenError(error)) {
      throw new AuthServiceError("USERNAME_TAKEN")
    }
    throw error
  }
}

function hasPgUniqueViolation(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === "object") {
      if ((current as { code?: unknown }).code === "23505") return true
      current = (current as { cause?: unknown }).cause
    } else {
      break
    }
  }
  return false
}

function isUsernameTakenError(error: unknown): boolean {
  if (hasPgUniqueViolation(error)) return true
  if (!(error instanceof APIError)) return false
  const code = String(
    (error.body as { code?: unknown } | undefined)?.code ?? ""
  ).toUpperCase()
  return (
    error.statusCode === 422 ||
    code.includes("USERNAME") ||
    code.includes("USER_ALREADY_EXISTS")
  )
}

/**
 * Deletes a household account while guaranteeing at least one account always
 * remains. All sessions and credentials for the account cascade-delete.
 */
export async function deleteHouseholdAccount(
  db: Database,
  userId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${HOUSEHOLD_ACCOUNT_LOCK_KEY})`
    )

    const rows = await tx.select({ id: user.id }).from(user)
    if (!rows.some((row) => row.id === userId)) {
      throw new AuthServiceError("ACCOUNT_NOT_FOUND")
    }
    if (rows.length <= 1) {
      throw new AuthServiceError("LAST_ACCOUNT_PROTECTED")
    }

    await tx.delete(user).where(eq(user.id, userId))
  })
}

export function changeOwnPassword(
  auth: AuthInstance,
  userId: string,
  headers: Headers,
  input: { currentPassword: string; newPassword: string }
): Promise<Headers> {
  return limitPasswordAttempts(`change-password:${userId}`, () =>
    verifyPasswordChange(auth, headers, input)
  )
}

async function verifyPasswordChange(
  auth: AuthInstance,
  headers: Headers,
  input: { currentPassword: string; newPassword: string }
): Promise<Headers> {
  try {
    const result = await auth.api.changePassword({
      headers,
      returnHeaders: true,
      body: {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: true,
      },
    })
    return result.headers
  } catch (error) {
    if (error instanceof APIError) {
      const code = String(
        (error.body as { code?: unknown } | undefined)?.code ?? ""
      ).toUpperCase()
      if (code.includes("INVALID_PASSWORD") || error.statusCode === 400) {
        throw new AuthServiceError("WRONG_CURRENT_PASSWORD")
      }
    }
    throw error
  }
}

export async function updateAccountLanguage(
  db: Database,
  userId: string,
  language: Locale
): Promise<Locale> {
  await db.update(user).set({ language }).where(eq(user.id, userId))
  return language
}

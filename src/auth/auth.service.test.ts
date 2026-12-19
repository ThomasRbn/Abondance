import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { session, user } from "@/db/schema"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { createAuth } from "./auth.server"
import {
  AuthServiceError,
  changeOwnPassword,
  createHouseholdAccount,
  deleteHouseholdAccount,
  getSessionUser,
  getSessionWithHeaders,
  hasAnyAccount,
  listHouseholdAccounts,
  setupFirstAccount,
  signInWithUsername,
  signOutSession,
  updateAccountLanguage,
} from "./auth.service"

const TEST_SECRET = "t".repeat(40)

function cookieHeaderFrom(headers: Headers): Headers {
  const cookies = headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .filter(Boolean)
    .join("; ")
  return new Headers(cookies ? { cookie: cookies } : {})
}

describe.skipIf(!testDatabaseUrl)("auth service", () => {
  const cleanups: (() => unknown)[] = []

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await cleanup()
    }
  })

  async function setupEnv() {
    const temp = await createTemporaryDatabase(testDatabaseUrl ?? "")
    cleanups.push(temp.drop)
    await migrateDatabase(temp.url)
    const { db, pool } = createDb(temp.url)
    cleanups.push(() => pool.end())
    const auth = createAuth(db, TEST_SECRET)
    return { db, auth }
  }

  it("creates the first account and closes public setup afterwards", async () => {
    const { db, auth } = await setupEnv()
    expect(await hasAnyAccount(db)).toBe(false)

    const created = await setupFirstAccount(db, auth, {
      username: "Thomas",
      password: "first-password-123",
      language: "fr",
    })
    expect(created.user.username).toBe("Thomas")
    expect(created.user.language).toBe("fr")
    expect(await hasAnyAccount(db)).toBe(true)

    const active = await getSessionUser(auth, cookieHeaderFrom(created.headers))
    expect(active).toEqual(created.user)

    await expect(
      setupFirstAccount(db, auth, {
        username: "intruder",
        password: "second-password-123",
      })
    ).rejects.toMatchObject({
      name: "AuthServiceError",
      code: "SETUP_ALREADY_COMPLETED",
    })
  })

  it("allows only one account under concurrent first-setup requests exceeding the pool size", async () => {
    const { db, auth } = await setupEnv()

    // Exceeds pg's default pool size (10) to verify concurrent setup never deadlocks the pool.
    const count = 16
    const results = await Promise.allSettled(
      Array.from({ length: count }, (_, index) =>
        setupFirstAccount(db, auth, {
          username: `member${index}`,
          password: "concurrent-password-123",
        })
      )
    )

    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(count - 1)
    for (const item of rejected) {
      expect(item.reason).toBeInstanceOf(AuthServiceError)
      expect((item.reason as AuthServiceError).code).toBe(
        "SETUP_ALREADY_COMPLETED"
      )
    }
    expect(await listHouseholdAccounts(db)).toHaveLength(1)
  })

  it("signs in case-insensitively, rejects invalid credentials, and signs out cleanly", async () => {
    const { db, auth } = await setupEnv()
    await setupFirstAccount(db, auth, {
      username: "Thomas",
      password: "secret-password-1",
      language: "en",
    })

    // Wrong password and unknown user both yield the same generic error.
    for (const attempt of [
      { username: "thomas", password: "wrong-password-1" },
      { username: "nobody", password: "secret-password-1" },
    ]) {
      await expect(signInWithUsername(db, auth, attempt)).rejects.toMatchObject(
        {
          code: "INVALID_CREDENTIALS",
        }
      )
    }

    const signedIn = await signInWithUsername(db, auth, {
      username: "THOMAS",
      password: "secret-password-1",
    })
    expect(signedIn.user.username).toBe("Thomas")
    expect(signedIn.user.language).toBe("en")

    const sessionHeaders = cookieHeaderFrom(signedIn.headers)
    expect(await getSessionUser(auth, sessionHeaders)).toEqual(signedIn.user)

    // Tampered or missing cookies are rejected.
    expect(await getSessionUser(auth, new Headers())).toBeNull()
    expect(
      await getSessionUser(
        auth,
        new Headers({ cookie: "abondance.session_token=forged.token" })
      )
    ).toBeNull()

    await signOutSession(auth, sessionHeaders)
    expect(await getSessionUser(auth, sessionHeaders)).toBeNull()
  })

  it("creates additional household accounts without leaving orphan sessions or hijacking duplicates", async () => {
    const { db, auth } = await setupEnv()
    const first = await setupFirstAccount(db, auth, {
      username: "thomas",
      password: "password-one-123",
      language: "fr",
    })

    const second = await createHouseholdAccount(db, auth, {
      username: "Marie",
      password: "password-two-123",
      language: "en",
    })
    expect(second.username).toBe("Marie")
    expect(second.language).toBe("en")

    // No orphan session left for the newly created user.
    const orphanSessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, second.id))
    expect(orphanSessions).toHaveLength(0)

    // Caller's session still works.
    expect(
      await getSessionUser(auth, cookieHeaderFrom(first.headers))
    ).toMatchObject({ id: first.user.id })

    // Duplicate username (case-insensitive) is refused.
    await expect(
      createHouseholdAccount(db, auth, {
        username: "MARIE",
        password: "another-password-123",
      })
    ).rejects.toMatchObject({ code: "USERNAME_TAKEN" })

    // Concurrent duplicate creates allow only one winner.
    const raced = await Promise.allSettled([
      createHouseholdAccount(db, auth, {
        username: "Alex",
        password: "password-alex-1",
      }),
      createHouseholdAccount(db, auth, {
        username: "alex",
        password: "password-alex-2",
      }),
    ])
    expect(raced.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    const failed = raced.find((r) => r.status === "rejected")
    expect(failed?.reason).toMatchObject({ code: "USERNAME_TAKEN" })
  })

  it("deletes accounts with session cascade and protects the last remaining account even under concurrency", async () => {
    const { db, auth } = await setupEnv()
    const first = await setupFirstAccount(db, auth, {
      username: "thomas",
      password: "password-one-123",
    })

    // Unknown ID reports ACCOUNT_NOT_FOUND even when only one account exists.
    await expect(
      deleteHouseholdAccount(db, "does-not-exist")
    ).rejects.toMatchObject({ code: "ACCOUNT_NOT_FOUND" })

    // Last remaining account cannot be deleted.
    await expect(
      deleteHouseholdAccount(db, first.user.id)
    ).rejects.toMatchObject({ code: "LAST_ACCOUNT_PROTECTED" })

    const second = await createHouseholdAccount(db, auth, {
      username: "marie",
      password: "password-two-123",
    })
    const secondSession = await signInWithUsername(db, auth, {
      username: "marie",
      password: "password-two-123",
    })
    expect(
      await getSessionUser(auth, cookieHeaderFrom(secondSession.headers))
    ).not.toBeNull()

    // Concurrent deletes of both remaining accounts leave exactly one standing.
    const raced = await Promise.allSettled([
      deleteHouseholdAccount(db, first.user.id),
      deleteHouseholdAccount(db, second.id),
    ])
    expect(raced.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    const rejected = raced.find((r) => r.status === "rejected")
    expect(rejected?.reason).toMatchObject({ code: "LAST_ACCOUNT_PROTECTED" })

    const remaining = await db.select({ id: user.id }).from(user)
    expect(remaining).toHaveLength(1)
    const survivorId = remaining[0]?.id

    // Whichever account was deleted has its session cascade-revoked; the survivor stays signed in.
    const firstHeaders = cookieHeaderFrom(first.headers)
    const secondHeaders = cookieHeaderFrom(secondSession.headers)
    const deletedHeaders =
      survivorId === first.user.id ? secondHeaders : firstHeaders
    const survivorHeaders =
      survivorId === first.user.id ? firstHeaders : secondHeaders

    expect(await getSessionUser(auth, deletedHeaders)).toBeNull()
    expect(await getSessionUser(auth, survivorHeaders)).toMatchObject({
      id: survivorId,
    })
  })

  it("changes password, rejects wrong current password, and revokes other sessions", async () => {
    const { db, auth } = await setupEnv()
    const first = await setupFirstAccount(db, auth, {
      username: "thomas",
      password: "old-password-123",
    })
    const otherDevice = await signInWithUsername(db, auth, {
      username: "thomas",
      password: "old-password-123",
    })

    const primaryCookie = cookieHeaderFrom(first.headers)
    const otherCookie = cookieHeaderFrom(otherDevice.headers)

    await expect(
      changeOwnPassword(auth, first.user.id, primaryCookie, {
        currentPassword: "not-the-password",
        newPassword: "new-password-456",
      })
    ).rejects.toMatchObject({ code: "WRONG_CURRENT_PASSWORD" })

    // Other session is still valid after a failed password change.
    expect(await getSessionUser(auth, otherCookie)).not.toBeNull()

    const refreshedHeaders = await changeOwnPassword(
      auth,
      first.user.id,
      primaryCookie,
      {
        currentPassword: "old-password-123",
        newPassword: "new-password-456",
      }
    )

    // Other device session is revoked; caller's refreshed cookie works.
    expect(await getSessionUser(auth, otherCookie)).toBeNull()
    expect(
      await getSessionUser(auth, cookieHeaderFrom(refreshedHeaders))
    ).toMatchObject({ id: first.user.id })

    // Old password no longer works; new password works.
    await expect(
      signInWithUsername(db, auth, {
        username: "thomas",
        password: "old-password-123",
      })
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" })

    const signedInAgain = await signInWithUsername(db, auth, {
      username: "thomas",
      password: "new-password-456",
    })
    expect(signedInAgain.user.id).toBe(first.user.id)
  })

  it("stores preferred language independently per account", async () => {
    const { db, auth } = await setupEnv()
    await setupFirstAccount(db, auth, {
      username: "thomas",
      password: "password-one-123",
      language: "fr",
    })
    const second = await createHouseholdAccount(db, auth, {
      username: "marie",
      password: "password-two-123",
      language: "fr",
    })

    await updateAccountLanguage(db, second.id, "en")

    const signedInFirst = await signInWithUsername(db, auth, {
      username: "thomas",
      password: "password-one-123",
    })
    const signedInSecond = await signInWithUsername(db, auth, {
      username: "marie",
      password: "password-two-123",
    })

    expect(signedInFirst.user.language).toBe("fr")
    expect(signedInSecond.user.language).toBe("en")
  })

  it.each(["jean.", ".jean", "j..r", "..", "-jean", "J.R", "a".repeat(30)])(
    "accepts the username %j, which the form allows",
    async (username) => {
      const { db, auth } = await setupEnv()
      const first = await setupFirstAccount(db, auth, {
        username,
        password: "password-one-123",
      })
      expect(first.user.username).toBe(username)

      await expect(
        createHouseholdAccount(db, auth, {
          username: username.toUpperCase(),
          password: "password-two-123",
        })
      ).rejects.toMatchObject({ code: "USERNAME_TAKEN" })

      const signedIn = await signInWithUsername(db, auth, {
        username,
        password: "password-one-123",
      })
      expect(signedIn.user.id).toBe(first.user.id)
    }
  )

  it("stops password guessing, even at once, without blocking other accounts", async () => {
    const { db, auth } = await setupEnv()
    const password = "password-one-123"
    await setupFirstAccount(db, auth, { username: "guessed", password })
    await createHouseholdAccount(db, auth, { username: "spared", password })

    const guesses = await Promise.allSettled(
      Array.from({ length: 15 }, (_, index) =>
        signInWithUsername(db, auth, {
          username: index % 2 ? "guessed" : " GUESSED ",
          password: `wrong-password-${index}`,
        })
      )
    )
    const codes = guesses.map((guess) =>
      guess.status === "rejected" ? guess.reason.code : "SIGNED_IN"
    )
    expect(codes.filter((c) => c === "INVALID_CREDENTIALS")).toHaveLength(10)
    expect(codes.filter((c) => c === "TOO_MANY_ATTEMPTS")).toHaveLength(5)

    // Even the right password waits, or guessing could go on.
    await expect(
      signInWithUsername(db, auth, { username: "guessed", password })
    ).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS" })
    await expect(
      signInWithUsername(db, auth, { username: "spared", password })
    ).resolves.toMatchObject({ user: { username: "spared" } })
  })

  it("limits guesses of the current password when changing it", async () => {
    const { db, auth } = await setupEnv()
    const first = await setupFirstAccount(db, auth, {
      username: "changer",
      password: "password-one-123",
    })
    const cookie = cookieHeaderFrom(first.headers)
    const change = (currentPassword: string) =>
      changeOwnPassword(auth, first.user.id, cookie, {
        currentPassword,
        newPassword: "password-two-123",
      })
    for (let i = 0; i < 10; i++) {
      await expect(change(`wrong-${i}`)).rejects.toMatchObject({
        code: "WRONG_CURRENT_PASSWORD",
      })
    }
    await expect(change("password-one-123")).rejects.toMatchObject({
      code: "TOO_MANY_ATTEMPTS",
    })
  })

  it("renews the cookie along with a session older than a day, and only then", async () => {
    const { db, auth } = await setupEnv()
    const first = await setupFirstAccount(db, auth, {
      username: "regular",
      password: "password-one-123",
    })
    const cookie = cookieHeaderFrom(first.headers)
    const day = 24 * 60 * 60 * 1000

    const fresh = await getSessionWithHeaders(auth, cookie)
    expect(fresh?.headers.getSetCookie()).toEqual([])

    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() + 5 * day) })
      .where(eq(session.userId, first.user.id))
    const renewed = await getSessionWithHeaders(auth, cookie)
    expect(renewed?.user).toEqual(first.user)
    expect(renewed?.headers.getSetCookie().join()).toMatch(
      /abondance\.session_token=.*Max-Age=2592000/
    )
    const [row] = await db.select().from(session)
    expect(row?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * day)

    await db.update(session).set({ expiresAt: new Date(Date.now() - 1000) })
    expect(await getSessionWithHeaders(auth, cookie)).toBeNull()
  })
})

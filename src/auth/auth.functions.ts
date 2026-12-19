import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { getDb } from "@/db/index.server"
import {
  type AuthErrorCode,
  changePasswordSchema,
  createAccountSchema,
  deleteAccountSchema,
  setupAccountSchema,
  signInSchema,
  updateLanguageSchema,
} from "./auth.schema"
import { getAuth } from "./auth.server"
import {
  AuthServiceError,
  changeOwnPassword,
  createHouseholdAccount,
  deleteHouseholdAccount,
  type HouseholdAccount,
  hasAnyAccount,
  listHouseholdAccounts,
  type SessionUser,
  setupFirstAccount,
  signInWithUsername,
  signOutSession,
  updateAccountLanguage,
} from "./auth.service"
import {
  applyAuthCookies,
  applyLocaleCookie,
  clearSessionCookie,
} from "./cookies.server"
import { getCurrentUser, requireCurrentSession } from "./session.server"

export type AuthState =
  | { hasAccounts: false; user: null }
  | { hasAccounts: true; user: SessionUser | null }

export const getAuthState = createServerFn({ method: "GET" }).handler(
  async (): Promise<AuthState> => {
    const db = getDb()
    const hasAccounts = await hasAnyAccount(db)
    if (!hasAccounts) {
      return { hasAccounts: false, user: null }
    }
    return { hasAccounts: true, user: await getCurrentUser() }
  }
)

export type SetupAccountResult =
  { ok: true; user: SessionUser } | { ok: false; error: AuthErrorCode }

export const setupFirstAccountFn = createServerFn({ method: "POST" })
  .validator(setupAccountSchema)
  .handler(async ({ data }): Promise<SetupAccountResult> => {
    const requestHeaders = getRequestHeaders()
    try {
      const { user, headers } = await setupFirstAccount(
        getDb(),
        getAuth(),
        data
      )
      applyAuthCookies(headers, requestHeaders)
      if (user.language) {
        applyLocaleCookie(user.language, requestHeaders)
      }
      return { ok: true, user }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  })

export type SignInResult =
  { ok: true; user: SessionUser } | { ok: false; error: AuthErrorCode }

export const signInFn = createServerFn({ method: "POST" })
  .validator(signInSchema)
  .handler(async ({ data }): Promise<SignInResult> => {
    const requestHeaders = getRequestHeaders()
    try {
      const { user, headers } = await signInWithUsername(
        getDb(),
        getAuth(),
        data
      )
      applyAuthCookies(headers, requestHeaders)
      if (user.language) {
        applyLocaleCookie(user.language, requestHeaders)
      }
      return { ok: true, user }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  })

export const signOutFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const requestHeaders = getRequestHeaders()
    const headers = await signOutSession(getAuth(), requestHeaders)
    applyAuthCookies(headers, requestHeaders)
    clearSessionCookie(requestHeaders)
    return { ok: true }
  }
)

export const listAccountsFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<HouseholdAccount[]> => {
    await requireCurrentSession()
    return listHouseholdAccounts(getDb())
  }
)

export type CreateAccountResult =
  { ok: true; account: HouseholdAccount } | { ok: false; error: AuthErrorCode }

export const createAccountFn = createServerFn({ method: "POST" })
  .validator(createAccountSchema)
  .handler(async ({ data }): Promise<CreateAccountResult> => {
    await requireCurrentSession()
    try {
      const account = await createHouseholdAccount(getDb(), getAuth(), data)
      return { ok: true, account }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  })

export type DeleteAccountResult =
  { ok: true; deletedSelf: boolean } | { ok: false; error: AuthErrorCode }

export const deleteAccountFn = createServerFn({ method: "POST" })
  .validator(deleteAccountSchema)
  .handler(async ({ data }): Promise<DeleteAccountResult> => {
    const currentUser = await requireCurrentSession()
    try {
      await deleteHouseholdAccount(getDb(), data.userId)
      const deletedSelf = data.userId === currentUser.id
      if (deletedSelf) {
        clearSessionCookie(getRequestHeaders())
      }
      return { ok: true, deletedSelf }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  })

export type ChangePasswordResult =
  { ok: true } | { ok: false; error: AuthErrorCode }

export const changePasswordFn = createServerFn({ method: "POST" })
  .validator(changePasswordSchema)
  .handler(async ({ data }): Promise<ChangePasswordResult> => {
    const currentUser = await requireCurrentSession()
    const requestHeaders = getRequestHeaders()
    try {
      const headers = await changeOwnPassword(
        getAuth(),
        currentUser.id,
        requestHeaders,
        data
      )
      applyAuthCookies(headers, requestHeaders)
      return { ok: true }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  })

export const updateMyLanguageFn = createServerFn({ method: "POST" })
  .validator(updateLanguageSchema)
  .handler(async ({ data }) => {
    const currentUser = await requireCurrentSession()
    const language = await updateAccountLanguage(
      getDb(),
      currentUser.id,
      data.language
    )
    return { language }
  })

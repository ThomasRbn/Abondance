import { z } from "zod"
import { locales } from "@/paraglide/runtime"

export const USERNAME_MIN = 2
export const USERNAME_MAX = 30
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(USERNAME_PATTERN)

// Passwords are never trimmed so spaces chosen by the user are preserved.
export const passwordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)

export const localeSchema = z.enum(locales)

export const setupAccountSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  language: localeSchema.optional(),
})

export const signInSchema = z.object({
  username: z.string().trim().min(1).max(USERNAME_MAX),
  password: z.string().min(1).max(PASSWORD_MAX),
})

export const createAccountSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  language: localeSchema.optional(),
})

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: passwordSchema,
})

export const deleteAccountSchema = z.object({
  userId: z.string().min(1).max(128),
})

export const updateLanguageSchema = z.object({
  language: localeSchema,
})

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "SETUP_ALREADY_COMPLETED"
  | "USERNAME_TAKEN"
  | "WRONG_CURRENT_PASSWORD"
  | "TOO_MANY_ATTEMPTS"
  | "LAST_ACCOUNT_PROTECTED"
  | "ACCOUNT_NOT_FOUND"

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase()
}

/**
 * Better Auth requires an email, which must be valid: "jean." or "j..r" are
 * fine usernames but not email names. "+" cannot appear in a username, so two
 * usernames never share an email.
 */
export function syntheticEmail(normalizedUsername: string): string {
  return `${normalizedUsername.replaceAll(".", "+")}@abondance.local`
}

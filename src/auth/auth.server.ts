import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { username } from "better-auth/plugins/username"
import type { Database } from "@/db/client"
import { getDb } from "@/db/index.server"
import * as schema from "@/db/schema"
import { readEnv } from "@/env"
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from "./auth.schema"
import { resolveAuthSecret } from "./secret.server"

export const AUTH_COOKIE_PREFIX = "abondance"
export const SESSION_COOKIE_NAME = `${AUTH_COOKIE_PREFIX}.session_token`

const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 30
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24

export function createAuth(
  db: Database,
  secret: string,
  baseURL = "http://localhost:3000"
) {
  return betterAuth({
    secret,
    baseURL,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    user: {
      additionalFields: {
        language: {
          type: "string",
          required: false,
          input: true,
        },
      },
    },
    session: {
      expiresIn: SESSION_DURATION_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      // We keep a consistent cookie name and apply the Secure flag per-request
      // in cookies.server.ts based on APP_URL / X-Forwarded-Proto.
      useSecureCookies: false,
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameValidator: (value) => USERNAME_PATTERN.test(value),
        displayUsernameValidator: (value) => USERNAME_PATTERN.test(value),
      }),
    ],
  })
}

export type AuthInstance = ReturnType<typeof createAuth>

let cachedAuth: AuthInstance | undefined

/** Shared Better Auth instance for the running server process. */
export function getAuth(): AuthInstance {
  if (!cachedAuth) {
    const env = readEnv()
    cachedAuth = createAuth(
      getDb(),
      resolveAuthSecret(),
      env.APP_URL || "http://localhost:3000"
    )
  }
  return cachedAuth
}

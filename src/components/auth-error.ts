import type { AuthErrorCode } from "@/auth/auth.schema"
import { m } from "@/paraglide/messages"

export function authErrorMessage(code: AuthErrorCode): string {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return m.auth_error_invalid_credentials()
    case "SETUP_ALREADY_COMPLETED":
      return m.auth_error_setup_completed()
    case "USERNAME_TAKEN":
      return m.auth_error_username_taken()
    case "WRONG_CURRENT_PASSWORD":
      return m.auth_error_wrong_current_password()
    case "TOO_MANY_ATTEMPTS":
      return m.auth_error_too_many_attempts()
    case "LAST_ACCOUNT_PROTECTED":
      return m.auth_error_last_account()
    case "ACCOUNT_NOT_FOUND":
      return m.auth_error_generic()
  }
}

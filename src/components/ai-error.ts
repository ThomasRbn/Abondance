import type { AiError } from "@/ai/ai.schema"
import { m } from "@/paraglide/messages"
import type { ImportError } from "@/recipes/import-status"

const messages: Record<AiError, () => string> = {
  NOT_CONFIGURED: m.ai_error_not_configured,
  INVALID_KEY: m.ai_error_invalid_key,
  UNREADABLE_KEY: m.ai_error_unreadable_key,
  UNKNOWN_MODEL: m.ai_error_unknown_model,
  RATE_LIMITED: m.ai_error_rate_limited,
  UNREACHABLE: m.ai_error_unreachable,
  TIMEOUT: m.ai_error_timeout,
  UNAVAILABLE: m.ai_error_unavailable,
  REFUSED: m.ai_error_refused,
  BAD_RESPONSE: m.ai_error_bad_response,
  WRONG_ANSWER: m.ai_error_wrong_answer,
}

export const aiErrorMessage = (error: AiError): string => messages[error]()

export function importErrorMessage(error: ImportError): string {
  if (error === "NO_RECIPE") return m.photo_import_error_empty()
  if (error === "FAILED") return m.import_error_failed()
  return aiErrorMessage(error)
}

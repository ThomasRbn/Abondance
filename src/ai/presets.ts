// Addresses to start from in the settings. Nothing else depends on them: any
// service with the same interface works.

export const geminiUrl =
  "https://generativelanguage.googleapis.com/v1beta/openai"

export const presets = {
  gemini: { name: "Google Gemini", url: geminiUrl },
  local: { name: "Ollama", url: "" },
  other: { name: "", url: "" },
}

export type Preset = keyof typeof presets

/**
 * Models to start from, by address. Both read printed cards well and have the
 * highest free limits: 500 requests a day each in December 2026, against 20
 * for the larger models (#13).
 */
export const suggestedModels: Record<
  string,
  { model: string; fallbackModel: string } | undefined
> = {
  [geminiUrl]: {
    model: "gemini-3.5-flash-lite",
    fallbackModel: "gemini-3.1-flash-lite",
  },
}

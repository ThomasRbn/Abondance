import { z } from "zod"
import { readBody } from "@/lib/read-body.server"
import type { AiError, AiFailure, AiResult } from "./ai.schema"

/** Where to send a request, and as whom. */
export type Endpoint = { url: string; key: string | null }

export type AiImage = { type: string; data: Uint8Array }

export type AiRequest<T> = {
  /** Names the format for the service. */
  name: string
  instructions: string
  text: string
  images: AiImage[]
  schema: z.ZodType<T>
}

const maxResponseBytes = 2 * 1024 * 1024
/** Reading several photos with a local model is slow. */
const defaultTimeout = 180_000

const failure = (error: AiError, detail: string | null = null): AiFailure => ({
  ok: false,
  error,
  detail,
})

const errorBody = z.object({ message: z.string() })
// Most services send an object; Gemini puts it in a list.
const errorSchema = z.union([
  z.object({ error: errorBody }).transform(({ error }) => error.message),
  z
    .tuple([z.object({ error: errorBody })])
    .rest(z.unknown())
    .transform(([{ error }]) => error.message),
  z.object({ error: z.string() }).transform(({ error }) => error),
])

const answerSchema = z.object({
  choices: z
    .tuple([z.object({ message: z.object({ content: z.string() }) })])
    .rest(z.unknown()),
})

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Some local models wrap their answer, whatever they are told. */
const unwrap = (text: string) =>
  text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, "$1")

function refusal(status: number, message: string | null): AiError {
  // Gemini answers 400, not 401, to a key that does not exist.
  if (status === 401 || status === 403 || /api.?key/i.test(message ?? "")) {
    return "INVALID_KEY"
  }
  if (status === 404) return "UNKNOWN_MODEL"
  if (status >= 500) return "UNAVAILABLE"
  return status === 429 ? "RATE_LIMITED" : "REFUSED"
}

/**
 * Asks a model for an answer in a given format, with the protocol that most
 * services and local servers share: OpenAI's "chat completions". Never throws,
 * and never reveals the key.
 */
export async function ask<T>(
  { url, key }: Endpoint,
  model: string,
  request: AiRequest<T>,
  timeout = defaultTimeout
): Promise<AiResult<T>> {
  const { $schema: _, ...schema } = z.toJSONSchema(request.schema)
  const content = [
    { type: "text", text: request.text },
    ...request.images.map(({ type, data }) => ({
      type: "image_url",
      image_url: {
        url: `data:${type};base64,${Buffer.from(data).toString("base64")}`,
      },
    })),
  ]
  try {
    const response = await fetch(`${url}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key && { Authorization: `Bearer ${key}` }),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: request.instructions },
          { role: "user", content },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: request.name, strict: true, schema },
        },
      }),
      // A redirect could take the key and the photos somewhere else.
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    })
    const bytes = await readBody(response, maxResponseBytes)
    const body = bytes && parseJson(new TextDecoder().decode(bytes))

    if (!response.ok) {
      const message = errorSchema.safeParse(body).data ?? null
      const detail =
        message &&
        (key ? message.replaceAll(key, "***") : message).slice(0, 300)
      return failure(
        refusal(response.status, message),
        detail ?? `HTTP ${response.status}`
      )
    }
    const answer = answerSchema.safeParse(body)
    if (!answer.success) return failure("BAD_RESPONSE")
    const data = request.schema.safeParse(
      parseJson(unwrap(answer.data.choices[0].message.content))
    )
    return data.success
      ? { ok: true, data: data.data, model }
      : failure("BAD_RESPONSE")
  } catch (error) {
    return failure(
      error instanceof Error && error.name === "TimeoutError"
        ? "TIMEOUT"
        : "UNREACHABLE"
    )
  }
}

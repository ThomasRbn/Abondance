import { z } from "zod"
import { type AiTask, aiTasks } from "./names"

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // Control characters have no place in a name or a header.
    .refine((value) => !/\p{Cc}/u.test(value))

const url = z
  .url({ protocol: /^https?$/ })
  .max(500)
  .transform((value) => value.replace(/\/+$/, ""))
  .refine((value) => {
    const { username, password } = new URL(value)
    // The path of a request goes at the end. A lone "?" counts too.
    return !username && !password && !/[?#]/.test(value)
  })

export const providerInputSchema = z.object({
  /** Null for a new one. */
  id: z.uuid().nullable(),
  name: line(100),
  url,
  /** Null keeps the stored key, or means that the service needs none. */
  key: z
    .string()
    .trim()
    .max(1000)
    .regex(/^[\x21-\x7e]+$/)
    .nullable(),
})

export type ProviderInput = z.infer<typeof providerInputSchema>

export const taskInputSchema = z.object({
  task: z.enum(aiTasks),
  /** Null stops using an AI for this task. */
  choice: z
    .object({
      providerId: z.uuid(),
      model: line(200),
      fallbackModel: line(200).nullable(),
    })
    .nullable(),
})

export type TaskInput = z.infer<typeof taskInputSchema>
export type TaskChoice = NonNullable<TaskInput["choice"]>

/** A provider as the browser sees it: the key never leaves the server. */
export type Provider = {
  id: string
  name: string
  url: string
  hasKey: boolean
}

export type AiError =
  | "NOT_CONFIGURED"
  /** The service refused the key or its account, or wants a key. */
  | "INVALID_KEY"
  /** The stored key cannot be decrypted: the server's secret has changed. */
  | "UNREADABLE_KEY"
  | "UNKNOWN_MODEL"
  | "RATE_LIMITED"
  | "UNREACHABLE"
  | "TIMEOUT"
  /** The service is overloaded or broken. */
  | "UNAVAILABLE"
  /** The service refused the request. */
  | "REFUSED"
  /** It answered, but not in the expected format. */
  | "BAD_RESPONSE"
  /** Test only: the format is right, but not what it read. */
  | "WRONG_ANSWER"

export type AiFailure = {
  ok: false
  error: AiError
  /** What the service said, without the key. */
  detail: string | null
}

export type AiResult<T> = { ok: true; data: T; model: string } | AiFailure

/** What each model of a task did with the sample. */
export type TestResult = {
  model: string
  /** Null when it passed. */
  error: AiError | null
  detail: string | null
}

export type TestReport = { ok: true; results: TestResult[] } | AiFailure

export type SaveProviderResult =
  | { ok: true; id: string }
  /** Gone, or its key must be typed again because it would go elsewhere. */
  | { ok: false; error: "DELETED" | "KEY_NEEDED" }

/** The configuration as the browser sees it. */
export type AiSettings = {
  providers: Provider[]
  tasks: { task: AiTask; choice: TaskChoice | null }[]
}

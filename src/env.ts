import { z } from "zod"

// Imported by scripts run with plain Node: keep it free of path aliases.

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim()
    return trimmed ? trimmed : undefined
  })

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  AUTH_SECRET: optionalNonEmpty.pipe(z.string().min(32).optional()),
  APP_URL: optionalNonEmpty.pipe(z.url({ protocol: /^https?$/ }).optional()),
})

export type Env = z.infer<typeof envSchema>

/** Reads the configuration from environment variables, or explains what is wrong. */
export function readEnv(
  source: Record<string, string | undefined> = process.env
): Env {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`)
  }
  return result.data
}

/** What is running, set when the image is built. */
export function readVersion(
  source: Record<string, string | undefined> = process.env
) {
  return {
    version: source.APP_VERSION || "dev",
    commit: source.APP_COMMIT || null,
    builtAt: source.APP_BUILT_AT || null,
  }
}

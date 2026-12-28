import { z } from "zod"

// Imported by scripts run with plain Node: keep it free of path aliases.

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim()
    return trimmed ? trimmed : undefined
  })

const envSchema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    AUTH_SECRET: optionalNonEmpty.pipe(z.string().min(32).optional()),
    APP_URL: optionalNonEmpty.pipe(z.url({ protocol: /^https?$/ }).optional()),
    /**
     * "web" leaves the background work to a "worker" container. Without a
     * role, the app does both.
     */
    APP_ROLE: optionalNonEmpty.pipe(z.enum(["web", "worker"]).optional()),
    /** Where photos and other files go, unless S3 is set up. */
    DATA_DIR: optionalNonEmpty,
    /** Another address for Open Food Facts, such as a mirror. */
    OPEN_FOOD_FACTS_URL: optionalNonEmpty.pipe(
      z.url({ protocol: /^https?$/ }).optional()
    ),
    S3_ENDPOINT: optionalNonEmpty.pipe(
      z.url({ protocol: /^https?$/ }).optional()
    ),
    S3_BUCKET: optionalNonEmpty,
    S3_REGION: optionalNonEmpty,
    S3_ACCESS_KEY_ID: optionalNonEmpty,
    S3_SECRET_ACCESS_KEY: optionalNonEmpty,
  })
  // Half a setup would silently store photos in the data folder instead.
  .superRefine((env, context) => {
    const required = [
      "S3_ENDPOINT",
      "S3_BUCKET",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
    ] as const
    if (!env.S3_REGION && required.every((name) => !env[name])) return
    for (const name of required.filter((name) => !env[name])) {
      context.addIssue({
        code: "custom",
        path: [name],
        message: "Required to store photos in S3",
      })
    }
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

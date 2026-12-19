import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AwsClient } from "aws4fetch"
import { readEnv } from "@/env"
import { createStorage } from "@/photos/storage.server"

/** The test S3 service, from TEST_S3_ENDPOINT: tests that need it skip without it. */
export const testS3Endpoint = process.env.TEST_S3_ENDPOINT

const DATABASE_URL = "postgres://unused/unused"

/** Settings for a new, empty folder. */
export async function localSettings() {
  const folder = await mkdtemp(join(tmpdir(), "abondance-storage-"))
  return {
    settings: { DATA_DIR: folder },
    cleanup: () => rm(folder, { recursive: true, force: true }),
  }
}

/** Settings for a new, empty bucket. It goes away with the test service. */
export async function s3Settings() {
  // The credentials in compose.yaml.
  const settings = {
    S3_ENDPOINT: testS3Endpoint ?? "",
    S3_BUCKET: `test-${randomUUID()}`,
    S3_ACCESS_KEY_ID: "abondance",
    S3_SECRET_ACCESS_KEY: "abondance-test",
  }
  const response = await new AwsClient({
    accessKeyId: settings.S3_ACCESS_KEY_ID,
    secretAccessKey: settings.S3_SECRET_ACCESS_KEY,
    region: "us-east-1",
    service: "s3",
  }).fetch(`${settings.S3_ENDPOINT}/${settings.S3_BUCKET}`, { method: "PUT" })
  if (!response.ok) throw new Error(await response.text())
  return { settings, cleanup: async () => {} }
}

/** Every kind of storage, so that the same tests run on each. */
export const storageKinds = [
  { kind: "local folder", available: true, createSettings: localSettings },
  {
    kind: "S3",
    available: Boolean(testS3Endpoint),
    createSettings: s3Settings,
  },
]

export const openStorage = (settings: Record<string, string>) =>
  createStorage(readEnv({ DATABASE_URL, ...settings }))

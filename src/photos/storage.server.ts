import { type Env, readEnv } from "@/env"
import { createLocalStorage } from "./local-storage.server"
import { createS3Storage } from "./s3-storage.server"

/** Where files are kept. Keys look like paths: "photos/<id>/large.webp". */
export type Storage = {
  /** Writes a whole file, or fails: never half of it. */
  write(key: string, data: Uint8Array): Promise<void>
  /** Null when there is no such file. */
  read(key: string): Promise<Uint8Array<ArrayBuffer> | null>
  /** Deletes files. Those already gone are fine. */
  delete(keys: string[]): Promise<void>
  /** The keys of every file in a folder, such as "photos". */
  list(folder: string): Promise<string[]>
}

/** S3-compatible storage when it is set up, the data folder otherwise. */
export function createStorage(env: Env): Storage {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env
  if (S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY) {
    return createS3Storage({
      endpoint: S3_ENDPOINT,
      bucket: S3_BUCKET,
      region: env.S3_REGION ?? "us-east-1",
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    })
  }
  return createLocalStorage(env.DATA_DIR ?? "/data")
}

let storage: Storage | undefined

/** The app's storage, opened on first use. */
export function getStorage(): Storage {
  storage ??= createStorage(readEnv())
  return storage
}

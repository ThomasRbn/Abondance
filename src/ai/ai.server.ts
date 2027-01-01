import { asc, eq } from "drizzle-orm"
import type { Database } from "@/db/client"
import { aiProvider, aiTask } from "@/db/schema"
import type {
  AiFailure,
  AiResult,
  AiSettings,
  ProviderInput,
  SaveProviderResult,
  TaskInput,
  TestReport,
  TestResult,
} from "./ai.schema"
import { type AiImage, type AiRequest, ask, type Endpoint } from "./chat.server"
import { convertRecipe, type ReadRecipe } from "./convert"
import { decryptKey, encryptKey } from "./key.server"
import { type AiTask, aiTasks } from "./names"
import { samplePage, sampleProducts } from "./sample"
import {
  type CopiedDate,
  type CopiedRecipe,
  chooseProductInstructions,
  copiedDateSchema,
  copiedRecipeSchema,
  type ProductChoice,
  type ProductChoiceInput,
  productChoiceSchema,
  readDateInstructions,
  readRecipeInstructions,
} from "./tasks"

/** The configuration, without the keys. */
export async function readAiSettings(db: Database): Promise<AiSettings> {
  const providers = await db
    .select()
    .from(aiProvider)
    .orderBy(asc(aiProvider.createdAt), asc(aiProvider.id))
  const tasks = await db.select().from(aiTask)
  return {
    providers: providers.map(({ id, name, url, encryptedKey }) => ({
      id,
      name,
      url,
      hasKey: encryptedKey !== null,
    })),
    tasks: aiTasks.map((name) => {
      const row = tasks.find(({ task }) => task === name)
      if (!row) return { task: name, choice: null }
      const { task, ...choice } = row
      return { task, choice }
    }),
  }
}

export function saveProvider(
  db: Database,
  { id, name, url, key }: ProviderInput
): Promise<SaveProviderResult> {
  return db.transaction(async (tx): Promise<SaveProviderResult> => {
    const encryptedKey = key ? encryptKey(key) : null
    if (!id) {
      const [created] = await tx
        .insert(aiProvider)
        .values({ name, url, encryptedKey })
        .returning({ id: aiProvider.id })
      if (!created) throw new Error("The provider was not created")
      return { ok: true, id: created.id }
    }
    const [current] = await tx
      .select()
      .from(aiProvider)
      .where(eq(aiProvider.id, id))
      .for("update")
    if (!current) return { ok: false, error: "DELETED" }
    // Otherwise, a stored key could be read by sending it to another address.
    if (key === null && current.encryptedKey && current.url !== url) {
      return { ok: false, error: "KEY_NEEDED" }
    }
    await tx
      .update(aiProvider)
      .set({ name, url, ...(key !== null && { encryptedKey }) })
      .where(eq(aiProvider.id, id))
    return { ok: true, id }
  })
}

/** Also stops the tasks that used it. */
export async function deleteProvider(db: Database, id: string) {
  await db.delete(aiProvider).where(eq(aiProvider.id, id))
}

/** False when the provider is gone. */
export function saveTask(
  db: Database,
  { task, choice }: TaskInput
): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!choice) {
      await tx.delete(aiTask).where(eq(aiTask.task, task))
      return true
    }
    const [provider] = await tx
      .select({ id: aiProvider.id })
      .from(aiProvider)
      .where(eq(aiProvider.id, choice.providerId))
      .for("share")
    if (!provider) return false
    await tx
      .insert(aiTask)
      .values({ task, ...choice })
      .onConflictDoUpdate({ target: aiTask.task, set: choice })
    return true
  })
}

const unusable = (error: "NOT_CONFIGURED" | "UNREADABLE_KEY"): AiFailure => ({
  ok: false,
  error,
  detail: null,
})

async function findEndpoint(
  db: Database,
  task: AiTask
): Promise<{ ok: true; endpoint: Endpoint; models: string[] } | AiFailure> {
  const [row] = await db
    .select({
      url: aiProvider.url,
      encryptedKey: aiProvider.encryptedKey,
      model: aiTask.model,
      fallbackModel: aiTask.fallbackModel,
    })
    .from(aiTask)
    .innerJoin(aiProvider, eq(aiProvider.id, aiTask.providerId))
    .where(eq(aiTask.task, task))
  if (!row) return unusable("NOT_CONFIGURED")
  const key = row.encryptedKey && decryptKey(row.encryptedKey)
  if (row.encryptedKey && !key) return unusable("UNREADABLE_KEY")
  return {
    ok: true,
    endpoint: { url: row.url, key },
    models: [
      ...new Set([
        row.model,
        ...(row.fallbackModel ? [row.fallbackModel] : []),
      ]),
    ],
  }
}

/** Another model of the same service would fail in the same way. */
const sameForAll = new Set(["INVALID_KEY", "UNREACHABLE"])

/**
 * Asks the model chosen for a task, then the fallback one if it fails. Only
 * the one asked for, if any, as long as it is still one of them.
 */
async function run<T>(
  db: Database,
  task: AiTask,
  request: AiRequest<T>,
  only: string | null = null
): Promise<AiResult<T>> {
  const found = await findEndpoint(db, task)
  if (!found.ok) return found
  let result: AiResult<T> = unusable("NOT_CONFIGURED")
  const isKnown = only !== null && found.models.includes(only)
  for (const model of isKnown ? [only] : found.models) {
    result = await ask(found.endpoint, model, request)
    if (result.ok) return result
    console.warn(`AI task ${task} failed with ${model}: ${result.error}`)
    if (sameForAll.has(result.error)) break
  }
  return result
}

const readRecipeRequest = (pages: AiImage[]): AiRequest<CopiedRecipe> => ({
  name: "recipe",
  instructions: readRecipeInstructions,
  text: `Copy this recipe. Number of photos: ${pages.length}.`,
  images: pages,
  schema: copiedRecipeSchema,
})

const chooseProductRequest = (
  input: ProductChoiceInput
): AiRequest<ProductChoice> => ({
  name: "product_choice",
  instructions: chooseProductInstructions,
  text: JSON.stringify(input),
  images: [],
  // A product that was not offered is no answer.
  schema: productChoiceSchema.refine(
    ({ choice }) =>
      choice === null || input.candidates.some(({ id }) => id === choice)
  ),
})

/** Reads a recipe on photos of its pages. */
export async function readRecipeFromPhotos(
  db: Database,
  pages: AiImage[],
  model: string | null = null
): Promise<AiResult<ReadRecipe>> {
  const request = readRecipeRequest(pages)
  const result = await run(db, "read_recipe", request, model)
  return result.ok ? { ...result, data: convertRecipe(result.data) } : result
}

/** Reads the date on a package, with the models that read the recipes. */
export const readDateFromPhoto = (
  db: Database,
  photo: AiImage,
  /** Says whether the day or the month comes first. */
  region: string
): Promise<AiResult<CopiedDate>> =>
  run(db, "read_recipe", {
    name: "package_date",
    instructions: readDateInstructions,
    text: `Copy the date. Country: ${region}.`,
    images: [photo],
    schema: copiedDateSchema,
  })

/** The models that can read a recipe, the fallback one first. */
export async function readingModels(db: Database): Promise<string[]> {
  const [row] = await db
    .select({ model: aiTask.model, fallbackModel: aiTask.fallbackModel })
    .from(aiTask)
    .where(eq(aiTask.task, "read_recipe"))
  if (!row) return []
  return [
    ...new Set([...(row.fallbackModel ? [row.fallbackModel] : []), row.model]),
  ]
}

/** Chooses the product that fits a need best. */
export const chooseProduct = (db: Database, input: ProductChoiceInput) =>
  run(db, "choose_product", chooseProductRequest(input))

/** Units count: 2 cl of oil instead of 2 tablespoons spoils a recipe. */
function readsSample({ ingredients }: ReadRecipe): boolean {
  const has = (name: RegExp, quantity: number, ...units: unknown[]) =>
    ingredients.some(
      (item) =>
        name.test(item.name) &&
        item.quantity === quantity &&
        units.includes(item.unit)
    )
  return (
    has(/lentil/i, 250, "g") &&
    has(/carot/i, 3, null, "piece") &&
    has(/huile/i, 2, "tbsp") &&
    has(/sel/i, 1, "pinch")
  )
}

/** Tries each model of a task on a sample whose answer is known. */
export async function testTask(
  db: Database,
  task: AiTask
): Promise<TestReport> {
  const found = await findEndpoint(db, task)
  if (!found.ok) return found
  const attempt = async (
    model: string
  ): Promise<{ result: AiResult<unknown>; right: boolean }> => {
    if (task === "read_recipe") {
      const request = readRecipeRequest([samplePage])
      const result = await ask(found.endpoint, model, request)
      return {
        result,
        right: result.ok && readsSample(convertRecipe(result.data)),
      }
    }
    const request = chooseProductRequest(sampleProducts)
    const result = await ask(found.endpoint, model, request)
    return { result, right: result.ok && result.data.choice === "b" }
  }
  const results = await Promise.all(
    found.models.map(async (model): Promise<TestResult> => {
      const { result, right } = await attempt(model)
      if (!result.ok) {
        return { model, error: result.error, detail: result.detail }
      }
      return { model, error: right ? null : "WRONG_ANSWER", detail: null }
    })
  )
  return { ok: true, results }
}

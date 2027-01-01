import { createServer } from "node:http"
import { setTimeout } from "node:timers/promises"
import { z } from "zod"
import type { CopiedRecipe } from "@/ai/tasks"

export const fakeAiKey = "fake-key-0123456789"

/** What the fake AI reads on any photo: the sample page of the app. */
export const sampleRecipe: CopiedRecipe = {
  handwriting: { crossedOut: [], added: [] },
  title: "Salade de lentilles",
  servings: 4,
  duration: 35,
  appliance: null,
  ingredients: [
    { name: "lentilles", quantity: "250", unit: "g", handwritten: null },
    { name: "carottes", quantity: "3", unit: null, handwritten: null },
    { name: "huile", quantity: "2", unit: "c. à soupe", handwritten: null },
    { name: "sel", quantity: "1", unit: "pincée", handwritten: null },
  ],
  steps: [
    {
      text: "Cuire les lentilles 25 minutes.",
      tasks: [
        {
          about: "lentilles",
          text: "Cuire les lentilles 25 minutes.",
          appliance: null,
          temperature: null,
          speed: null,
          duration: 25,
          program: null,
        },
      ],
    },
  ],
  unreadable: [],
}

/** What it reads on any package. */
const sampleDate = {
  printed: "À consommer jusqu’au 05/01/31",
  day: 5,
  month: 1,
  year: 31,
}

const requestSchema = z.object({
  model: z.string(),
  messages: z.array(
    z.object({ role: z.string(), content: z.unknown() }).strict()
  ),
  response_format: z.object({
    type: z.literal("json_schema"),
    json_schema: z.object({
      name: z.string(),
      strict: z.literal(true),
      schema: z.record(z.string(), z.unknown()),
    }),
  }),
})

export type FakeAiRequest = {
  path: string
  authorization: string | undefined
  body: z.infer<typeof requestSchema>
}

type Reply = { status?: number; headers?: Record<string, string>; body: string }

const answer = (content: string): Reply => ({
  body: JSON.stringify({ choices: [{ message: { content } }] }),
})

const refuse = (status: number, message: string): Reply => ({
  status,
  body: JSON.stringify({ error: { message } }),
})

/**
 * A fake AI service: tests need no account and no key. The name of the model
 * says how it behaves; any other name does not exist.
 */
const models: Record<string, (task: string) => Reply | null> = {
  good: (task) =>
    answer(
      JSON.stringify(
        task === "recipe"
          ? sampleRecipe
          : task === "package_date"
            ? sampleDate
            : { choice: "b", reason: "Ce sont des lentilles." }
      )
    ),
  fenced: () => answer(`\`\`\`json\n${JSON.stringify(sampleRecipe)}\n\`\`\`\n`),
  "wrong-answer": (task) =>
    answer(
      JSON.stringify(
        task === "recipe"
          ? { ...sampleRecipe, ingredients: [] }
          : { choice: "a", reason: "Au hasard." }
      )
    ),
  "wrong-unit": () =>
    answer(
      JSON.stringify({
        ...sampleRecipe,
        ingredients: sampleRecipe.ingredients.map((item) =>
          item.name === "huile" ? { ...item, unit: "cl" } : item
        ),
      })
    ),
  "invented-product": () =>
    answer(JSON.stringify({ choice: "z", reason: "Inventé." })),
  "wrong-format": () => answer(JSON.stringify({ title: "Salade" })),
  chatty: () => answer("Voici votre recette !"),
  empty: () => ({ body: JSON.stringify({ choices: [] }) }),
  html: () => ({ body: "<html>" }),
  huge: () => answer("x".repeat(3 * 1024 * 1024)),
  limited: () => refuse(429, "Quota exceeded"),
  broken: () => ({ status: 500, body: "oops" }),
  // As Gemini answers to a key that does not exist.
  "gemini-bad-key": () => ({
    status: 400,
    body: JSON.stringify([
      {
        error: { code: 400, message: "API key not valid.", status: "INVALID" },
      },
    ]),
  }),
  leaky: () => refuse(400, `Bad request from ${fakeAiKey}`),
  redirect: () => ({ status: 307, headers: { Location: "/stolen" }, body: "" }),
  silent: () => null,
  "no-date": () =>
    answer(
      JSON.stringify({ printed: null, day: null, month: null, year: null })
    ),
  untitled: () => answer(JSON.stringify({ ...sampleRecipe, title: null })),
  "no-recipe": () =>
    answer(
      JSON.stringify({
        ...sampleRecipe,
        title: null,
        ingredients: [],
        steps: [],
      })
    ),
  // Answers after a second: see below.
  slow: () => answer(JSON.stringify(sampleRecipe)),
}

export async function startFakeAi() {
  const requests: FakeAiRequest[] = []
  const paths: string[] = []
  const server = createServer(async (request, response) => {
    const path = request.url ?? ""
    paths.push(path)
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const reply = (): Reply | null => {
      if (path !== "/v1/chat/completions") return refuse(404, "No such page")
      const { authorization } = request.headers
      if (authorization !== `Bearer ${fakeAiKey}`) {
        return refuse(401, "Incorrect key")
      }
      const body = requestSchema.parse(
        JSON.parse(Buffer.concat(chunks).toString())
      )
      requests.push({ path, authorization, body })
      const model = Object.hasOwn(models, body.model) && models[body.model]
      return model
        ? model(body.response_format.json_schema.name)
        : refuse(404, `No model ${body.model}`)
    }
    const result = reply()
    if (!result) return
    if (requests.at(-1)?.body.model === "slow") await setTimeout(1000)
    response
      .writeHead(result.status ?? 200, {
        "Content-Type": "application/json",
        ...result.headers,
      })
      .end(result.body)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("no port")
  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    /** The valid requests, in order. */
    requests,
    /** Every page asked for. */
    paths,
    async stop() {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

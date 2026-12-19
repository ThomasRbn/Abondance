import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { fakeAiKey, sampleRecipe, startFakeAi } from "@/test/ai"
import type { AiError } from "./ai.schema"
import { ask, type Endpoint } from "./chat.server"
import { copiedRecipeSchema } from "./tasks"

let ai: Awaited<ReturnType<typeof startFakeAi>>
let endpoint: Endpoint

beforeAll(async () => {
  ai = await startFakeAi()
  endpoint = { url: ai.url, key: fakeAiKey }
})
afterAll(() => ai.stop())
beforeEach(() => {
  ai.requests.length = 0
  ai.paths.length = 0
})

const request = {
  name: "recipe",
  instructions: "Copy the recipe.",
  text: "Two photos.",
  images: [
    { type: "image/webp", data: new Uint8Array([1, 2, 3]) },
    { type: "image/jpeg", data: new Uint8Array([4]) },
  ],
  schema: copiedRecipeSchema,
}

describe("ask", () => {
  it("sends the images in order with the format, and checks the answer", async () => {
    const result = await ask(endpoint, "good", request)
    expect(result).toEqual({ ok: true, data: sampleRecipe, model: "good" })
    const body = ai.requests[0]?.body
    expect(body?.messages).toEqual([
      { role: "system", content: "Copy the recipe." },
      {
        role: "user",
        content: [
          { type: "text", text: "Two photos." },
          {
            type: "image_url",
            image_url: { url: "data:image/webp;base64,AQID" },
          },
          {
            type: "image_url",
            image_url: { url: "data:image/jpeg;base64,BA==" },
          },
        ],
      },
    ])
    // Strict services want every field required and nothing else.
    expect(body?.response_format.json_schema.schema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: Object.keys(copiedRecipeSchema.shape),
    })
  })

  it("accepts JSON in a code block", async () => {
    expect(await ask(endpoint, "fenced", request)).toMatchObject({
      ok: true,
      data: sampleRecipe,
    })
  })

  it.each<[string, AiError]>([
    ["wrong-format", "BAD_RESPONSE"],
    ["chatty", "BAD_RESPONSE"],
    ["empty", "BAD_RESPONSE"],
    ["html", "BAD_RESPONSE"],
    ["huge", "BAD_RESPONSE"],
    ["limited", "RATE_LIMITED"],
    ["broken", "UNAVAILABLE"],
    ["gemini-bad-key", "INVALID_KEY"],
    ["does-not-exist", "UNKNOWN_MODEL"],
    ["redirect", "UNREACHABLE"],
  ])("says what is wrong with %s", async (model, error) => {
    expect(await ask(endpoint, model, request)).toMatchObject({
      ok: false,
      error,
    })
    expect(ai.paths).toEqual(["/v1/chat/completions"])
  })

  it("says that a key is wrong or missing", async () => {
    for (const key of ["wrong", null]) {
      expect(await ask({ ...endpoint, key }, "good", request)).toMatchObject({
        error: "INVALID_KEY",
        detail: "Incorrect key",
      })
    }
  })

  it("hides the key when the service repeats it", async () => {
    expect(await ask(endpoint, "leaky", request)).toEqual({
      ok: false,
      error: "REFUSED",
      detail: "Bad request from ***",
    })
  })

  it("gives up on a service that does not answer", async () => {
    expect(await ask(endpoint, "silent", request, 100)).toMatchObject({
      error: "TIMEOUT",
    })
    const nowhere = { url: "http://127.0.0.1:1/v1", key: null }
    expect(await ask(nowhere, "good", request)).toMatchObject({
      error: "UNREACHABLE",
    })
  })
})

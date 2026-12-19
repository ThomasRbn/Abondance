import { afterEach, describe, expect, it, vi } from "vitest"
import { ReadFailed, readPages } from "./photo-import"

afterEach(() => vi.unstubAllGlobals())

const encode = (text: string) => new TextEncoder().encode(text)

/** Answers with these pieces, cut anywhere as a network does. */
function answerWith(pieces: Uint8Array[], status = 200) {
  const body = new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(piece)
      controller.close()
    },
  })
  vi.stubGlobal("fetch", async () => new Response(body, { status }))
}

const read = (onStep = vi.fn()) =>
  readPages([new Blob(["a"])], onStep, new AbortController().signal)

describe("readPages", () => {
  it("tells the steps, then gives the answer", async () => {
    const answer = { ok: false, error: "TIMEOUT", detail: "é" }
    const bytes = encode(
      `{"step":"read"}\n{"step":"retry"}\n${JSON.stringify({ answer })}\n`
    )
    // One byte at a time: lines and accents are cut in the middle.
    answerWith(Array.from(bytes, (byte) => Uint8Array.of(byte)))
    const onStep = vi.fn()
    expect(await read(onStep)).toEqual(answer)
    expect(onStep.mock.calls).toEqual([["read"], ["retry"]])
  })

  it("fails when the answer never comes", async () => {
    answerWith([encode('{"step":"read"}\n{"answer":{"ok"')])
    await expect(read()).rejects.toThrow("cut off")
  })

  it("fails with the status of a refusal", async () => {
    answerWith([], 413)
    const error = await read().catch((error) => error)
    expect(error).toBeInstanceOf(ReadFailed)
    expect(error.status).toBe(413)
  })
})

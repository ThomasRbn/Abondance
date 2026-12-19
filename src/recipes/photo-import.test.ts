import { afterEach, describe, expect, it, vi } from "vitest"
import type { ImportState } from "./import-status"
import { cancelled, ReadFailed, readPages } from "./photo-import"

afterEach(() => vi.unstubAllGlobals())

const state = (changes: Partial<ImportState>): ImportState => ({
  status: "waiting",
  error: null,
  retryInMinutes: null,
  recipeId: null,
  ...changes,
})

/** Sends a page, then gives these states one after the other. */
function read(
  states: (ImportState | null | Error)[],
  controller = new AbortController()
) {
  vi.stubGlobal("fetch", async () =>
    Response.json({ id: "import-id" }, { status: 201 })
  )
  const get = vi.fn(async (_id: string) => {
    const next = states.length > 1 ? states.shift() : states[0]
    if (next instanceof Error) throw next
    return next ?? null
  })
  const remove = vi.fn(async (_id: string) => {})
  const onStep = vi.fn()
  const answer = readPages(
    [new Blob(["a"])],
    onStep,
    controller.signal,
    { get, remove },
    1
  )
  return { answer, get, remove, onStep }
}

describe("readPages", () => {
  it("follows the import until its recipe", async () => {
    const { answer, get, remove, onStep } = read([
      state({}),
      new Error("offline"),
      state({ status: "reading" }),
      state({ status: "done", recipeId: "recipe-id" }),
    ])
    expect(await answer).toEqual({ status: "done", recipeId: "recipe-id" })
    expect(onStep.mock.calls).toEqual([["wait"], ["read"]])
    expect(get).toHaveBeenCalledWith("import-id")
    expect(remove).not.toHaveBeenCalled()
  })

  it("removes a failed import: its pages are still on screen", async () => {
    const { answer, remove } = read([
      state({ status: "failed", error: "NO_RECIPE" }),
    ])
    expect(await answer).toEqual({ status: "failed", error: "NO_RECIPE" })
    expect(remove).toHaveBeenCalledExactlyOnceWith("import-id")
  })

  it("stops following a paused import, or after losing the server", async () => {
    const paused = read([state({ error: "RATE_LIMITED", retryInMinutes: 5 })])
    expect(await paused.answer).toEqual({ status: "paused" })
    expect(paused.remove).not.toHaveBeenCalled()
    const lost = read([new Error("offline")])
    expect(await lost.answer).toEqual({ status: "paused" })
    expect(lost.remove).not.toHaveBeenCalled()
  })

  it("says when someone else removed it", async () => {
    expect(await read([null]).answer).toEqual({
      status: "failed",
      error: "FAILED",
    })
  })

  it.each([
    ["removes it when cancelled", cancelled, 1],
    ["leaves it alone when the page is left", undefined, 0],
  ])("%s", async (_, reason, times) => {
    const controller = new AbortController()
    const { answer, get, remove } = read([state({})], controller)
    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    controller.abort(reason)
    await answer.catch(() => {})
    expect(remove).toHaveBeenCalledTimes(times)
  })

  it("fails with the status of a refusal", async () => {
    const { answer, get } = read([state({})])
    void answer.catch(() => {})
    vi.stubGlobal("fetch", async () => new Response(null, { status: 413 }))
    const error = await readPages(
      [new Blob(["a"])],
      vi.fn(),
      new AbortController().signal,
      { get, remove: vi.fn() }
    ).catch((error) => error)
    expect(error).toBeInstanceOf(ReadFailed)
    expect(error.status).toBe(413)
  })
})

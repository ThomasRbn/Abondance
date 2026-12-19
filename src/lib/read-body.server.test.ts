import { describe, expect, it } from "vitest"
import { readBody } from "./read-body.server"

/** A body sent in pieces, without saying how large it is. */
function streamed(chunks: number, size: number) {
  let sent = 0
  let cancelled = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent === chunks) return controller.close()
        sent += 1
        controller.enqueue(new Uint8Array(size).fill(sent))
      },
      cancel() {
        cancelled = true
      },
    },
    { highWaterMark: 0 }
  )
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    duplex: "half",
  }
  return {
    request: new Request("http://localhost", init),
    sent: () => sent,
    cancelled: () => cancelled,
  }
}

describe("readBody", () => {
  it("reads up to the limit, in order", async () => {
    const { request } = streamed(3, 2)
    expect([...((await readBody(request, 6)) ?? [])]).toEqual([
      1, 1, 2, 2, 3, 3,
    ])
  })

  it("stops reading as soon as the limit is passed", async () => {
    const body = streamed(1000, 10)
    expect(await readBody(body.request, 25)).toBeNull()
    expect(body.sent()).toBe(3)
    expect(body.cancelled()).toBe(true)
  })

  it("reads nothing when the announced size is too large", async () => {
    const body = streamed(1, 1)
    body.request.headers.set("content-length", "26")
    expect(await readBody(body.request, 25)).toBeNull()
    expect(body.sent()).toBe(0)
  })

  it("accepts a request without a body", async () => {
    const request = new Request("http://localhost", { method: "POST" })
    expect((await readBody(request, 5))?.byteLength).toBe(0)
  })
})

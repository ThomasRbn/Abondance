// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { SecondReading } from "@/recipes/import-status"
import { ReadAgain } from "./read-again"

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

function show(
  changes: Partial<SecondReading> | null,
  models = ["better", "usual"]
) {
  const actions = {
    start: vi.fn(async (_: string) => {}),
    retry: vi.fn(async (_: string) => {}),
    cancel: vi.fn(async (_: string) => {}),
    refresh: vi.fn(async () => {}),
  }
  const second = changes && {
    id: "a",
    status: "waiting" as const,
    error: null,
    retryInMinutes: null,
    model: "better",
    reading: null,
    ...changes,
  }
  const { container } = render(
    <ReadAgain models={models} second={second} {...actions} interval={10} />
  )
  return { user: userEvent.setup(), container, ...actions }
}
const button = (name: string) => screen.getByRole("button", { name })

describe("ReadAgain", () => {
  it("suggests the first model, and reads with the one chosen", async () => {
    const { user, start, refresh } = show(null)
    const select = screen.getByLabelText<HTMLSelectElement>("Model")
    expect(select.value).toBe("better")
    await user.selectOptions(select, "usual")
    await user.click(button("Read again"))
    expect(start).toHaveBeenCalledExactlyOnceWith("usual")
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  })

  it("follows the reading, and can give up on it", async () => {
    const { user, cancel, refresh } = show({ status: "reading" })
    expect(screen.getByText("Being read")).toBeDefined()
    await waitFor(() => expect(refresh.mock.calls.length).toBeGreaterThan(1))
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    await user.click(screen.getByRole("button"))
    expect(cancel).toHaveBeenCalledExactlyOnceWith("a")
  })

  it("says why it stopped, and tries again", async () => {
    const { user, retry, refresh } = show({
      status: "failed",
      error: "UNREACHABLE",
    })
    expect(screen.getByText(/cannot be reached/)).toBeDefined()
    expect(refresh).not.toHaveBeenCalled()
    await user.click(button("Try again"))
    expect(retry).toHaveBeenCalledExactlyOnceWith("a")
  })

  it("says when it could not start", async () => {
    const { user, start } = show(null)
    start.mockRejectedValueOnce(new Error("offline"))
    await user.click(button("Read again"))
    expect(await screen.findByText(/^That did not work\./)).toBeDefined()
    expect(button("Read again")).toHaveProperty("disabled", false)
  })

  it("has nothing to offer without AI, or once the form compares", () => {
    expect(show(null, []).container.textContent).toBe("")
    cleanup()
    expect(show({ status: "done" }).container.textContent).toBe("")
    cleanup()
    // The AI was removed in the meantime: it can still be given up.
    show({ status: "failed", error: "NOT_CONFIGURED" }, [])
    expect(screen.getAllByRole("button")).toHaveLength(2)
  })
})

// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { PendingImport } from "@/recipes/import-status"
import { PendingImports } from "./pending-imports"

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const item = (changes: Partial<PendingImport>): PendingImport => ({
  id: "a",
  status: "waiting",
  error: null,
  retryInMinutes: null,
  firstPageId: null,
  ...changes,
})

function show(imports: PendingImport[]) {
  const actions = {
    refresh: vi.fn(async () => {}),
    retry: vi.fn(async (_: string) => {}),
    remove: vi.fn(async (_: string) => {}),
  }
  render(<PendingImports imports={imports} {...actions} interval={10} />)
  return { user: userEvent.setup(), ...actions }
}

describe("PendingImports", () => {
  it("says what each one is doing", () => {
    show([
      item({ status: "reading" }),
      item({ id: "b", error: "RATE_LIMITED", retryInMinutes: 5 }),
      item({ id: "c" }),
      item({ id: "d", status: "failed", error: "NO_RECIPE" }),
      item({ id: "e", status: "failed" }),
    ])
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent)
    expect(rows[0]).toContain("Being read")
    expect(rows[1]).toContain("Trying again in 5 minutes.")
    expect(rows[2]).toContain("Waiting")
    expect(rows[3]).toContain("No recipe was found")
    expect(rows[4]).toContain("failed several times")
    // Nothing to retry for those that go on by themselves.
    expect(
      screen
        .getAllByRole("button", { name: /^Try again/ })
        .map((button) => button.getAttribute("aria-label"))
    ).toEqual([
      "Try again: Import 2",
      "Try again: Import 4",
      "Try again: Import 5",
    ])
  })

  it("follows those that go on, and leaves failed ones alone", async () => {
    const active = show([item({})])
    await waitFor(() =>
      expect(active.refresh.mock.calls.length).toBeGreaterThan(1)
    )
    cleanup()
    const failed = show([item({ status: "failed" })])
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(failed.refresh).not.toHaveBeenCalled()
  })

  it("goes on following after a refresh that fails", async () => {
    const { refresh } = show([item({})])
    // Vitest fails on a rejection that nobody handles.
    refresh.mockRejectedValueOnce(new Error("offline"))
    await waitFor(() => expect(refresh.mock.calls.length).toBeGreaterThan(2))
  })

  it("tries again, and says when that does not work", async () => {
    const { user, retry, refresh } = show([item({ status: "failed" })])
    const button = screen.getByRole("button", { name: /^Try again/ })
    retry.mockRejectedValueOnce(new Error("offline"))
    await user.click(button)
    expect(document.querySelector("[aria-live]")?.textContent).toBe(
      "That did not work. Check your connection and try again."
    )
    await user.click(button)
    expect(retry).toHaveBeenLastCalledWith("a")
    expect(refresh).toHaveBeenCalledOnce()
    expect(document.querySelector("[aria-live]")?.textContent).toBe("")
  })

  it("removes one only when it is confirmed", async () => {
    const { user, remove } = show([item({ status: "failed" })])
    const button = screen.getByRole("button", { name: /^Remove/ })
    vi.stubGlobal("confirm", () => false)
    await user.click(button)
    expect(remove).not.toHaveBeenCalled()
    vi.stubGlobal("confirm", () => true)
    await user.click(button)
    expect(remove).toHaveBeenCalledExactlyOnceWith("a")
  })
})

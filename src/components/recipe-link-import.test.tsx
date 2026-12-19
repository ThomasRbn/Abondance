// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { LinkResult } from "@/recipes/link"
import { RecipeLinkImport } from "./recipe-link-import"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, ...props }: { to: string }) => <a href={to} {...props} />,
}))

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const link = "https://site.test/pie"
async function submit(
  typed: string,
  answer: () => Promise<LinkResult> = async () => ({ ok: true, recipeId: "a" })
) {
  const read = vi.fn(answer)
  const onRead = vi.fn(async () => {})
  render(<RecipeLinkImport read={read} onRead={onRead} />)
  const user = userEvent.setup()
  const input = screen.getByLabelText("Link of the recipe")
  if (typed) await user.type(input, typed)
  await user.click(screen.getByRole("button", { name: "Import the recipe" }))
  return { read, onRead, user, input }
}
const screenshots = () =>
  screen.queryByRole("link", { name: "Import screenshots" })

describe("RecipeLinkImport", () => {
  it("opens the recipe that was read", async () => {
    const { read, onRead } = await submit(link)
    expect(read).toHaveBeenCalledExactlyOnceWith(link)
    expect(onRead).toHaveBeenCalledExactlyOnceWith("a")
  })

  it("does not ask the server about something else than a link", async () => {
    const { read, input } = await submit("pie")
    expect(read).not.toHaveBeenCalled()
    expect(screen.getByRole("alert").textContent).toContain("not a link")
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(screenshots()).toBeNull()
  })

  it("offers screenshots when the page cannot be read", async () => {
    const { onRead } = await submit(link, async () => ({
      ok: false,
      error: "NO_RECIPE",
    }))
    expect(screen.getByRole("alert").textContent).toContain("no recipe")
    expect(screenshots()?.getAttribute("href")).toBe("/recipes/import")
    expect(onRead).not.toHaveBeenCalled()
  })

  it("can try again when the server did not answer", async () => {
    const { read, user } = await submit(link, async () => {
      throw new Error("offline")
    })
    expect(screen.getByRole("alert").textContent).not.toBe("")
    expect(screenshots()).toBeNull()
    await user.click(screen.getByRole("button", { name: "Import the recipe" }))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("reads once, however many times the button is pressed", async () => {
    const { read, user } = await submit(link, () => new Promise(() => {}))
    await user.click(screen.getByRole("button", { name: "Reading the page…" }))
    expect(read).toHaveBeenCalledTimes(1)
  })
})

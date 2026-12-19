// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { FavoriteButton } from "./favorite-button"

beforeEach(() => overwriteGetLocale(() => "fr"))
afterEach(cleanup)

const button = () => screen.getByRole("button", { name: "Favori" })
const pressed = () => button().getAttribute("aria-pressed")

describe("FavoriteButton", () => {
  it("shows the choice at once and saves it once", async () => {
    let finish = () => {}
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const onFailed = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(
      <FavoriteButton favorite={false} save={save} onFailed={onFailed} />
    )
    await user.click(button())
    expect(pressed()).toBe("true")
    await user.click(button())
    expect(save).toHaveBeenCalledExactlyOnceWith(true)
    rerender(<FavoriteButton favorite save={save} onFailed={onFailed} />)
    finish()
    await vi.waitFor(() =>
      expect(button().getAttribute("aria-disabled")).not.toBe("true")
    )
    expect(pressed()).toBe("true")
    expect(onFailed).not.toHaveBeenCalledWith(true)
  })

  it("takes the choice back when it was not saved", async () => {
    const onFailed = vi.fn()
    const user = userEvent.setup()
    render(
      <FavoriteButton
        favorite
        save={() => Promise.reject(new Error("offline"))}
        onFailed={onFailed}
      />
    )
    await user.click(button())
    await vi.waitFor(() => expect(onFailed).toHaveBeenLastCalledWith(true))
    expect(pressed()).toBe("true")
  })
})

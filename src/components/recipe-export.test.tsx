// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { RecipeExport } from "./recipe-export"

beforeEach(() => overwriteGetLocale(() => "fr"))
afterEach(cleanup)

const recipes = [
  { id: "a", title: "Dal" },
  { id: "b", title: "Flan" },
  { id: "c", title: "Pizza" },
]
const sent = () =>
  new FormData(document.querySelector("form") ?? undefined).getAll("id")
const button = () => screen.getByRole<HTMLButtonElement>("button")

describe("RecipeExport", () => {
  it("sends every recipe at first, then only those chosen", async () => {
    const user = userEvent.setup()
    render(<RecipeExport recipes={recipes} />)
    expect(sent()).toEqual(["a", "b", "c"])
    expect(button().textContent).toBe("Exporter 3 recettes")

    await user.click(screen.getByLabelText("Flan"))
    expect(sent()).toEqual(["a", "c"])
    const all = screen.getByLabelText<HTMLInputElement>("Toutes les recettes")
    expect(all.indeterminate).toBe(true)
    await user.click(all)
    expect(sent()).toEqual(["a", "b", "c"])
    await user.click(all)
    expect(sent()).toEqual([])
    expect(button().disabled).toBe(true)
    await user.click(screen.getByLabelText("Dal"))
    expect(button().textContent).toBe("Exporter 1 recette")
  })

  it("has nothing to export without recipes", () => {
    render(<RecipeExport recipes={[]} />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})

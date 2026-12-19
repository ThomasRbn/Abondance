// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createFormatter } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { Recipe } from "@/recipes/recipes.schema"
import { RecipeIngredients } from "./recipe-ingredients"

const format = createFormatter("fr", { region: "FR", currency: "EUR" })
const ingredients: Recipe["ingredients"] = [
  { name: "Œufs", quantity: 3, unit: null },
  { name: "Farine", quantity: 1, unit: "kg" },
  { name: "Sel", quantity: null, unit: "pinch" },
]

function setup(recipe: Partial<Recipe> = {}) {
  render(
    <RecipeIngredients
      recipe={{ servings: 4, ingredients, ...recipe }}
      format={format}
    />
  )
  return userEvent.setup()
}

const less = () => screen.getByRole("button", { name: "Une personne de moins" })
const more = () => screen.getByRole("button", { name: "Une personne de plus" })
const reset = () => screen.queryByRole("button", { name: /Revenir à/ })
const rows = () =>
  screen
    .getAllByRole("listitem")
    .map((row) => row.textContent?.replace(/[\u00a0\u202f]/g, " "))

beforeEach(() => overwriteGetLocale(() => "fr"))
afterEach(cleanup)

describe("RecipeIngredients", () => {
  it("adapts the quantities, then goes back to the recipe's", async () => {
    const user = setup()
    const original = ["Œufs3", "Farine1 kg", "Selpincée"]
    expect(rows()).toEqual(original)
    expect(reset()).toBeNull()

    await user.click(less())
    await user.click(less())
    expect(screen.getByText("2 personnes")).toBeTruthy()
    expect(rows()).toEqual(["Œufs1,5", "Farine500 g", "Selpincée"])
    expect(screen.getByText(/étapes/)).toBeTruthy()

    await user.click(
      screen.getByRole("button", { name: "Revenir à 4 personnes" })
    )
    expect(rows()).toEqual(original)
    expect(reset()).toBeNull()
    expect(document.activeElement?.textContent).toBe("4 personnes")
  })

  it("comes back to the exact quantities one step at a time", async () => {
    const user = setup({
      ingredients: [{ name: "Riz", quantity: 333, unit: "g" }],
    })
    await user.click(more())
    expect(rows()).toEqual(["Riz415 g"])
    await user.click(less())
    expect(rows()).toEqual(["Riz333 g"])
  })

  it.each([
    [1, less, more, "1 personne"],
    [100, more, less, "100 personnes"],
  ])("stops at %d", async (servings, blocked, free, text) => {
    const user = setup({ servings })
    expect(blocked().getAttribute("aria-disabled")).toBe("true")
    expect(free().getAttribute("aria-disabled")).not.toBe("true")
    await user.click(blocked())
    expect(screen.getByText(text)).toBeTruthy()
  })

  it("offers nothing to adapt without ingredients", () => {
    setup({ ingredients: [] })
    expect(screen.getByText("Aucun ingrédient.")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })
})

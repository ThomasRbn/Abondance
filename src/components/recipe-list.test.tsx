// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RecipeSummary } from "@/recipes/recipes.schema"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => (
    <a href="/recipe">{children}</a>
  ),
}))

const summary = (
  title: string,
  changes: Partial<RecipeSummary> = {}
): RecipeSummary => ({
  id: title,
  title,
  servings: 4,
  duration: null,
  appliance: null,
  source: null,
  ingredientNames: [],
  appliances: [],
  ...changes,
})
const recipes = [
  summary("Flan", { duration: 60, appliances: ["Four"] }),
  summary("Pizza", { duration: 25, appliances: ["Four"], source: "Carnet" }),
  summary("Salade", { duration: 10 }),
]

let RecipeList: typeof import("./recipe-list").RecipeList

beforeEach(async () => {
  // The filters outlive the component: each test starts with fresh modules.
  vi.resetModules()
  const { overwriteGetLocale } = await import("@/paraglide/runtime")
  overwriteGetLocale(() => "fr")
  ;({ RecipeList } = await import("./recipe-list"))
})
afterEach(cleanup)

const titles = () =>
  screen.queryAllByRole("link").map((link) => {
    const text = link.textContent ?? ""
    return recipes.find((recipe) => text.includes(recipe.title))?.title
  })
const select = (name: string) =>
  screen.getByRole<HTMLSelectElement>("combobox", { name })

describe("RecipeList", () => {
  it("combines the search and the filters, then clears them all", async () => {
    const user = userEvent.setup()
    render(<RecipeList recipes={recipes} />)
    expect(titles()).toEqual(["Flan", "Pizza", "Salade"])
    expect(screen.queryByText(/recettes?$/)).toBeNull()

    await user.selectOptions(select("Temps"), "30")
    expect(titles()).toEqual(["Pizza", "Salade"])
    expect(screen.getByText("2 recettes")).toBeTruthy()
    await user.selectOptions(select("Appareil"), "Four")
    expect(titles()).toEqual(["Pizza"])
    expect(screen.getByText("1 recette")).toBeTruthy()
    await user.type(screen.getByRole("searchbox"), "flan")
    expect(titles()).toEqual([])
    expect(screen.getByText("Aucune recette ne correspond.")).toBeTruthy()

    await user.click(screen.getByRole("button", { name: "Tout effacer" }))
    expect(titles()).toEqual(["Flan", "Pizza", "Salade"])
    expect(select("Temps").value).toBe("")
    expect(document.activeElement).toBe(screen.getByRole("searchbox"))
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("finds the same list again after leaving it", async () => {
    const user = userEvent.setup()
    const { unmount } = render(<RecipeList recipes={recipes} />)
    await user.type(screen.getByRole("searchbox"), "pizza")
    unmount()
    render(<RecipeList recipes={recipes} />)
    expect(titles()).toEqual(["Pizza"])
  })

  it("forgets a choice that no recipe has any more", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<RecipeList recipes={recipes} />)
    await user.selectOptions(select("Source"), "Carnet")
    expect(titles()).toEqual(["Pizza"])
    rerender(<RecipeList recipes={recipes.filter((r) => !r.source)} />)
    expect(titles()).toEqual(["Flan", "Salade"])
  })

  it("offers no filter that has nothing to choose from", () => {
    render(<RecipeList recipes={[summary("Salade")]} />)
    expect(screen.queryByRole("combobox", { name: "Appareil" })).toBeNull()
    expect(screen.queryByRole("combobox", { name: "Source" })).toBeNull()
  })
})

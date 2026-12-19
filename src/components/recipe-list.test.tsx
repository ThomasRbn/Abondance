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
  version: 1,
  title,
  servings: 4,
  duration: null,
  appliance: null,
  source: null,
  favorite: false,
  photoId: null,
  status: "approved",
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

  it("shows favorites, and only them when asked", async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <RecipeList recipes={[...recipes, summary("Dal", { favorite: true })]} />
    )
    expect(screen.getAllByRole("img", { name: "Favori" })).toHaveLength(1)
    const button = screen.getByRole("button", { name: "Favoris" })
    await user.click(button)
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(screen.getAllByRole("link")).toHaveLength(1)
    expect(screen.getByRole("link").textContent).toContain("Dal")

    // Without any favorite left, the list must not stay empty.
    rerender(<RecipeList recipes={recipes} />)
    expect(titles()).toEqual(["Flan", "Pizza", "Salade"])
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("shows a small photo over the letter", () => {
    const { container } = render(
      <RecipeList recipes={[summary("Dal", { photoId: "abc" })]} />
    )
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "/api/photos/abc/small"
    )
    expect(screen.getByText("D")).toBeTruthy()
  })

  it("offers no filter that has nothing to choose from", () => {
    render(<RecipeList recipes={[summary("Salade")]} />)
    expect(screen.queryByRole("combobox", { name: "Appareil" })).toBeNull()
    expect(screen.queryByRole("combobox", { name: "Source" })).toBeNull()
  })

  it("gives the chosen recipe, and leaves the filters of the list alone", async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    const { unmount } = render(<RecipeList recipes={recipes} onPick={onPick} />)
    await user.type(screen.getByRole("searchbox"), "pizz")
    expect(titles()).toEqual([])
    await user.click(screen.getByRole("button", { name: /Pizza/ }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith("Pizza")
    unmount()
    render(<RecipeList recipes={recipes} />)
    expect(titles()).toEqual(["Flan", "Pizza", "Salade"])
  })
})

// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { ShoppingItem } from "@/shopping/list"
import { ShoppingList } from "./shopping-list"

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    params,
    children,
  }: {
    params: { recipeId: string }
    children: React.ReactNode
  }) => <a href={`/recipes/${params.recipeId}`}>{children}</a>,
}))

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const format = createFormatter("en", { region: "FR", currency: "EUR" })
const item = (changes: Partial<ShoppingItem>): ShoppingItem => ({
  key: changes.name ?? "a",
  name: "Flour",
  amounts: [{ quantity: 1.2, unit: "kg" }],
  vague: false,
  uses: [
    { mealId: "m", recipeId: "pie", title: "Pie", quantity: 200, unit: "g" },
  ],
  ...changes,
})

it("says how much to buy, and for which recipes", () => {
  render(
    <ShoppingList
      format={format}
      items={[
        item({}),
        item({
          name: "Onion",
          amounts: [
            { quantity: 200, unit: "g" },
            { quantity: 2, unit: null },
          ],
        }),
        item({ name: "Salt", amounts: [], vague: true }),
        item({ name: "Oil", vague: true }),
      ]}
    />
  )
  const rows = [...document.querySelectorAll("summary")].map((row) =>
    row.textContent?.replaceAll("\u00a0", " ")
  )
  expect(rows).toEqual([
    expect.stringMatching(/^Flour1[.,]2 kg$/),
    "Onion200 g + 2",
    "Saltno quantity",
    expect.stringMatching(/^Oilat least 1[.,]2 kg$/),
  ])
  const links = screen.getAllByRole("link", { hidden: true })
  expect(links[0]?.getAttribute("href")).toBe("/recipes/pie")
  expect(links[0]?.textContent).toContain("Pie")
})

// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type { Restock, StockItem } from "@/pantry/pantry.schema"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { Pantry } from "./pantry"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

const item = (name: string, change: Partial<StockItem> = {}): StockItem => ({
  id: name,
  key: name,
  name,
  aisle: null,
  location: "cupboard",
  amount: { tracking: "approximate", level: "full" },
  isUncertain: false,
  ...change,
})
const actions = {
  add: vi.fn(),
  change: vi.fn(),
  undo: vi.fn(),
  restock: vi.fn(),
  refresh: vi.fn(),
}
let waiting = 0
let restock: Restock[] = []
const show = (...items: StockItem[]) =>
  render(
    <Pantry
      items={items}
      names={["Rice"]}
      toPutAway={waiting}
      restock={restock}
      format={createFormatter("en", { region: "FR", currency: "EUR" })}
      actions={actions}
    />
  )
const button = (name: string) => screen.getByRole("button", { name })
const adding = () => within(screen.getByRole("form", { name: "Add a product" }))

beforeEach(() => {
  waiting = 0
  restock = []
  overwriteGetLocale(() => "en")
  actions.add.mockReset().mockResolvedValue(1)
  actions.change.mockReset().mockResolvedValue(2)
  actions.undo.mockReset().mockResolvedValue(true)
  actions.restock.mockReset().mockResolvedValue(undefined)
  actions.refresh.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

it("groups what is at home by location, with what is left", () => {
  show(
    item("Rice", { amount: { tracking: "exact", quantity: 1.5, unit: "kg" } }),
    item("Milk", { location: "fridge" })
  )
  const cupboards = screen.getByRole("region", { name: "Cupboards" })
  expect(cupboards.textContent).toMatch(/Rice1,5\skg/)
  expect(
    within(screen.getByRole("region", { name: "Fridge" })).getByText("Full")
  ).toBeTruthy()
  expect(screen.queryByRole("region", { name: "Freezer" })).toBeNull()
})

it("leads to what was bought and waits", () => {
  waiting = 3
  show()
  expect(
    screen
      .getByRole("link", { name: "3 purchases to put away" })
      .getAttribute("href")
  ).toBe("/pantry/put-away")
})

it("adds a product by its name alone, ready for the next one", async () => {
  const user = userEvent.setup()
  show()
  expect(screen.getByText("Nothing yet")).toBeTruthy()
  const name = adding().getByRole("combobox", { name: "Add a product" })
  await user.type(name, " Rice {Enter}")
  expect(actions.add).toHaveBeenCalledWith({
    name: "Rice",
    location: null,
    amount: { tracking: "approximate", level: "full" },
  })
  expect(await screen.findByText("Put away: Rice")).toBeTruthy()
  expect(document.activeElement).toBe(name)
  expect((name as HTMLInputElement).value).toBe("")
})

it("asks for a name, and for the quantity of what is measured", async () => {
  const user = userEvent.setup()
  show()
  await user.click(button("Add"))
  expect(screen.getByText("Enter the product.")).toBeTruthy()
  await user.type(adding().getByRole("combobox", { name: /^Add/ }), "Rice")
  await user.selectOptions(adding().getByLabelText("Left"), "Exact quantity")
  await user.click(button("Add"))
  expect(actions.add).not.toHaveBeenCalled()
  const quantity = adding().getByLabelText("Quantity")
  expect(document.activeElement).toBe(quantity)
  await user.type(quantity, "1,5")
  await user.selectOptions(adding().getByLabelText("Unit"), "kg")
  await user.selectOptions(adding().getByLabelText("Location"), "Freezer")
  await user.click(button("Add"))
  expect(actions.add).toHaveBeenCalledWith({
    name: "Rice",
    location: "freezer",
    amount: { tracking: "exact", quantity: 1.5, unit: "kg" },
  })
})

it("uses and finishes with one tap, and undoes", async () => {
  const user = userEvent.setup()
  show(
    item("Rice"),
    item("Milk", { amount: { tracking: "approximate", level: "opened" } }),
    item("Oil", { amount: { tracking: "approximate", level: "almost_empty" } })
  )
  await user.click(button("Opened: Rice"))
  expect(actions.change).toHaveBeenLastCalledWith({
    id: "Rice",
    change: { type: "use", level: "opened" },
  })
  await user.click(button("Almost empty: Milk"))
  expect(actions.change).toHaveBeenLastCalledWith({
    id: "Milk",
    change: { type: "use", level: "almost_empty" },
  })
  expect(screen.queryByRole("button", { name: /empty: Oil|Opened: Oil/ })).toBe(
    null
  )
  await user.click(button("Finished: Oil"))
  const status = screen.getByRole("status")
  expect(document.activeElement).toBe(status)
  await user.click(within(status).getByRole("button", { name: "Undo" }))
  expect(actions.undo).toHaveBeenCalledWith(2)
  expect(await screen.findByText("Undone.")).toBeTruthy()

  await user.click(button("Finished: Oil"))
  actions.undo.mockResolvedValueOnce(false)
  await user.click(button("Undo"))
  expect(await screen.findByText(/^This product has changed/)).toBeTruthy()
})

it("corrects a product, from what it is", async () => {
  const user = userEvent.setup()
  show(
    item("Rice", { amount: { tracking: "exact", quantity: 1.5, unit: "kg" } })
  )
  await user.click(screen.getByRole("button", { expanded: false }))
  const form = within(screen.getByRole("form", { name: "Edit: Rice" }))
  expect(form.getByLabelText<HTMLInputElement>("Quantity").value).toBe("1,5")
  await user.clear(form.getByLabelText("Name"))
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(form.getByText("Enter the product.")).toBeTruthy()
  await user.type(form.getByLabelText("Name"), "Round rice")
  await user.selectOptions(form.getByLabelText("Left"), "Opened")
  await user.selectOptions(form.getByLabelText("Location"), "Fridge")
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(actions.change).toHaveBeenCalledWith({
    id: "Rice",
    change: {
      type: "correct",
      name: "Round rice",
      location: "fridge",
      amount: { tracking: "approximate", level: "opened" },
    },
  })
  expect(screen.queryByRole("form", { name: "Edit: Rice" })).toBeNull()
})

it("says when a change failed, or came too late", async () => {
  const user = userEvent.setup()
  show(item("Rice"))
  actions.change.mockRejectedValueOnce(new Error("offline"))
  await user.click(button("Finished: Rice"))
  expect(screen.getByRole("alert").textContent).not.toBe("")
  actions.change.mockResolvedValueOnce(null)
  await user.click(button("Finished: Rice"))
  expect(await screen.findByText(/no longer there: Rice/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()

  // What was typed stays.
  actions.add.mockRejectedValueOnce(new Error("offline"))
  const name = adding().getByRole<HTMLInputElement>("combobox", {
    name: /^Add/,
  })
  await user.type(name, "Oil{Enter}")
  expect(name.value).toBe("Oil")
})

it("still says that a change is saved when the list cannot be read", async () => {
  const user = userEvent.setup()
  actions.refresh.mockRejectedValueOnce(new Error("offline"))
  show(item("Rice"))
  await user.click(button("Finished: Rice"))
  expect(await screen.findByRole("button", { name: "Undo" })).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toBe("")
})

it("confirms what is in doubt with one tap", async () => {
  const user = userEvent.setup()
  show(item("Rice", { isUncertain: true }), item("Milk"))
  expect(screen.getAllByText("To check")).toHaveLength(1)
  await user.click(button("Still there: Rice"))
  expect(actions.change).toHaveBeenCalledWith({
    id: "Rice",
    change: { type: "confirm" },
  })
  await user.click(button("Undo"))
  expect(actions.undo).toHaveBeenCalledWith(2)
})

it("sets when to buy a product again", async () => {
  const user = userEvent.setup()
  show(item("Rice"))
  await user.click(screen.getByRole("button", { expanded: false }))
  const form = within(
    screen.getByRole("form", { name: "Suggest buying more (Rice)" })
  )
  const save = form.getByRole("button", { name: "Save restock level" })
  await user.selectOptions(form.getByLabelText("Suggest buying more"), "below")
  await user.click(save)
  // It needs an amount.
  expect(actions.restock).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(form.getByLabelText("Quantity"))
  await user.type(form.getByLabelText("Quantity"), "500")
  await user.selectOptions(form.getByLabelText("Unit"), "g")
  await user.click(save)
  expect(actions.restock).toHaveBeenLastCalledWith({
    name: "Rice",
    rule: { quantity: 500, unit: "g" },
  })
  await user.selectOptions(
    form.getByLabelText("Suggest buying more"),
    "almost_empty"
  )
  await user.click(save)
  expect(actions.restock).toHaveBeenLastCalledWith({
    name: "Rice",
    rule: { quantity: null, unit: null },
  })
})

it("lists the restock levels, even of what is finished", async () => {
  const user = userEvent.setup()
  restock = [
    { key: "Coffee", name: "Coffee", quantity: null, unit: null },
    { key: "Rice", name: "Rice", quantity: 500, unit: "g" },
  ]
  show(item("Rice"))
  const levels = within(screen.getByRole("region", { name: "Restock levels" }))
  expect(levels.getByText("Almost empty or finished")).toBeTruthy()
  expect(levels.getByText(/^Less than 500\sg$/)).toBeTruthy()
  await user.click(button("Remove restock level: Coffee"))
  expect(actions.restock).toHaveBeenCalledWith({ name: "Coffee", rule: null })
})

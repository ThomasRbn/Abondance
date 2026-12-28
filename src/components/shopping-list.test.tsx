// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type { RestockAnswer } from "@/pantry/pantry.schema"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { ShoppingItem } from "@/shopping/list"
import type {
  AnswerInput,
  EditInput,
  ExtraInput,
} from "@/shopping/shopping.schema"
import { ShoppingList } from "./shopping-list"

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string
    params?: { recipeId: string }
    children: React.ReactNode
  }) => <a href={params ? `/recipes/${params.recipeId}` : to}>{children}</a>,
}))

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const format = createFormatter("en", { region: "FR", currency: "EUR" })
const item = (changes: Partial<ShoppingItem>): ShoppingItem => ({
  key: changes.name ?? "a",
  ingredientId: changes.name ?? "flour",
  name: "Flour",
  aisle: null,
  staple: false,
  toCheck: false,
  amounts: [{ quantity: 1.2, unit: "kg" }],
  vague: false,
  uses: [
    { mealId: "m", recipeId: "pie", title: "Pie", quantity: 200, unit: "g" },
  ],
  askedFor: null,
  answer: null,
  fromStock: [],
  extras: [],
  calculated: null,
  isRemoved: false,
  isChecked: false,
  ...changes,
})

const actions = () => ({
  setToBuy: vi.fn(async (_: string, __: boolean) => {}),
  setStaple: vi.fn(async (_: string, __: boolean) => {}),
  addExtra: vi.fn(async (_: ExtraInput) => {}),
  answerRestock: vi.fn(async (_: RestockAnswer) => {}),
  removeExtra: vi.fn(async (_: string) => {}),
  answer: vi.fn(async (_: AnswerInput) => {}),
  undoAnswer: vi.fn(async (_: string) => {}),
  edit: vi.fn(async (_: EditInput) => {}),
  check: vi.fn((_: ShoppingItem, __: boolean) => {}),
  finish: vi.fn(async () => {}),
  refresh: vi.fn(async () => {}),
})

it("sets aside what is at home, and says what was taken from it", () => {
  const fromStock = [{ quantity: 300, unit: "g" as const }]
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={actions()}
      items={[
        item({ fromStock }),
        item({ name: "Rice", amounts: [], fromStock }),
        item({
          name: "Sugar",
          calculated: { amounts: [], vague: false },
          fromStock,
        }),
      ]}
    />
  )
  const home = screen.getByRole("region", { name: "Already at home" })
  expect(within(home).getAllByRole("listitem")).toHaveLength(1)
  expect(within(home).getByText("Rice")).toBeTruthy()
  expect(within(home).getByText("300 g")).toBeTruthy()
  expect(screen.queryByRole("checkbox", { name: /Rice/ })).toBeNull()
  // In the details of the two others.
  expect(screen.getAllByText("Already at home")).toHaveLength(3)
  expect(screen.getByText(/^Calculated: nothing/)).toBeTruthy()
  expect(
    screen
      .getByRole("link", { name: "Correct the pantry" })
      .getAttribute("href")
  ).toBe("/pantry")
})

it("says how much to buy, and for which recipes", () => {
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={actions()}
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

it("asks before buying a staple", async () => {
  const user = userEvent.setup()
  const done = actions()
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[
        item({ name: "Salt", aisle: "spices", staple: true, toCheck: true }),
        item({ name: "Leek", aisle: "produce" }),
        item({ name: "Oil", aisle: "spices", staple: true }),
      ]}
    />
  )
  expect(
    screen.getAllByRole("heading").map((heading) => heading.textContent)
  ).toEqual(["To check", "Fruit and vegetables", "Spices and condiments"])
  await user.click(screen.getByRole("button", { name: "Buy: Salt" }))
  expect(done.setToBuy).toHaveBeenLastCalledWith("Salt", true)
  await user.click(screen.getByText("Leek"))
  await user.click(screen.getByText("I usually have some: ask me"))
  expect(done.setStaple).toHaveBeenLastCalledWith("Leek", true)
  await user.click(screen.getByText("Oil"))
  await user.click(screen.getByText("I have some after all"))
  expect(done.setToBuy).toHaveBeenLastCalledWith("Oil", false)
  expect(done.refresh).toHaveBeenCalledTimes(3)
  done.setToBuy.mockRejectedValueOnce(new Error("offline"))
  await user.click(screen.getByRole("button", { name: "Buy: Salt" }))
  expect(screen.getByRole("alert").textContent).toContain("failed")
})

it("adds an item, and keeps what was typed when it fails", async () => {
  const user = userEvent.setup()
  const done = actions()
  render(
    <ShoppingList
      suggestions={["Coffee"]}
      restock={[]}
      format={format}
      actions={done}
      items={[]}
    />
  )
  const name = screen.getByLabelText<HTMLInputElement>("Add an item", {
    selector: "input",
  })
  const quantity = screen.getByLabelText<HTMLInputElement>("Quantity")
  const add = screen.getByRole("button", { name: "Add" })
  await user.click(add)
  expect(screen.getByText("Name the item.")).toBeTruthy()
  expect(document.activeElement).toBe(name)
  await user.type(name, " Milk ")
  await user.type(quantity, "lots")
  await user.click(add)
  expect(quantity.getAttribute("aria-invalid")).toBe("true")
  expect(document.activeElement).toBe(quantity)
  await user.clear(quantity)
  await user.selectOptions(screen.getByLabelText("Unit"), "l")
  await user.click(add)
  expect(quantity.getAttribute("aria-invalid")).toBe("true")
  expect(done.addExtra).not.toHaveBeenCalled()

  await user.type(quantity, "1,5")
  done.addExtra.mockRejectedValueOnce(new Error("offline"))
  await user.click(add)
  expect(screen.getByRole("alert").textContent).toContain("failed")
  expect([name.value, quantity.value]).toEqual([" Milk ", "1,5"])
  await user.click(add)
  expect(done.addExtra).toHaveBeenLastCalledWith({
    name: "Milk",
    quantity: 1.5,
    unit: "l",
  })
  expect(screen.getByRole("status").textContent).toBe("Added: Milk")
  expect([name.value, quantity.value]).toEqual(["", ""])
  expect(document.activeElement).toBe(name)

  await user.click(screen.getByRole("button", { name: "Add: Coffee" }))
  expect(done.addExtra).toHaveBeenLastCalledWith({
    name: "Coffee",
    quantity: null,
    unit: null,
  })
})

it("removes what was added by hand, and puts it back", async () => {
  const user = userEvent.setup()
  const done = actions()
  const extra = {
    id: "e",
    name: "Bin bags",
    quantity: null,
    unit: null,
    isLeftover: false,
  }
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[
        item({
          name: "Bin bags",
          amounts: [],
          vague: true,
          uses: [],
          extras: [extra],
        }),
      ]}
    />
  )
  const row = screen.getByText("Bin bags")
  // "No quantity" would only be noise here.
  expect(row.closest("summary")?.textContent).toBe("Bin bags")
  await user.click(row)
  // Asked for by hand, it is bought whatever is left at home.
  expect(screen.queryByText("I usually have some: ask me")).toBeNull()
  await user.click(screen.getByRole("button", { name: "Remove: Bin bags" }))
  expect(done.removeExtra).toHaveBeenCalledWith("e")
  expect(document.activeElement).toBe(screen.getByRole("status"))
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(done.addExtra).toHaveBeenCalledWith({
    name: "Bin bags",
    quantity: null,
    unit: null,
    isAgain: true,
  })
})

it("keeps the keyboard on the item that moves", async () => {
  const user = userEvent.setup()
  const salt = { name: "Salt", staple: true }
  const list = (toCheck: boolean) => (
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[item({ name: "Leek" }), item({ ...salt, toCheck })]}
    />
  )
  const done = actions()
  const { rerender } = render(list(true))
  done.refresh.mockImplementationOnce(async () => rerender(list(false)))
  await user.click(screen.getByRole("button", { name: "Buy: Salt" }))
  const row = screen.getByText("Salt").closest("summary")
  expect(document.activeElement).toBe(row)
  await user.keyboard("{Enter}")
  // The page can be drawn a little after the answer.
  await user.click(screen.getByText("I have some after all"))
  rerender(list(true))
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Buy: Salt" })
  )
})

it("leaves the keyboard alone once someone went elsewhere", async () => {
  const user = userEvent.setup()
  const done = actions()
  const salt = item({ name: "Salt", staple: true, toCheck: true })
  const leek = item({ name: "Leek" })
  const list = (items: ShoppingItem[]) => (
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={items}
    />
  )
  const { rerender } = render(list([salt, leek]))
  await user.click(screen.getByRole("button", { name: "Buy: Salt" }))
  // Its meal was removed by someone else.
  rerender(list([leek]))
  const row = screen.getByText("Leek").closest("summary")
  row?.focus()
  rerender(list([{ ...salt, toCheck: false }, leek]))
  expect(document.activeElement).toBe(row)
})

const show = (items: ShoppingItem[], done = actions()) => {
  const list = (items: ShoppingItem[]) => (
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={items}
    />
  )
  const { rerender } = render(list(items))
  return { done, update: (items: ShoppingItem[]) => rerender(list(items)) }
}

it("checks items off, even while something else is being saved", async () => {
  const user = userEvent.setup()
  const { done, update } = show([item({ name: "Leek" }), item({ name: "Oil" })])
  done.finish.mockImplementation(() => new Promise(() => {}))
  await user.click(screen.getByRole("button", { name: "Shopping is done" }))
  await user.click(screen.getByRole("button", { name: "Finish" }))
  const oil = () =>
    screen.getByRole<HTMLInputElement>("checkbox", {
      name: "Got it: Oil",
      hidden: true,
    })
  oil().click()
  expect(done.check).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: "Oil" }),
    true
  )
  update([item({ name: "Leek" }), item({ name: "Oil", isChecked: true })])
  expect(oil().checked).toBe(true)
})

it("changes a quantity, and goes back to the calculated one", async () => {
  const user = userEvent.setup()
  const { done, update } = show([item({ name: "Leek" })])
  const change = { name: "Change the quantity: Leek" }
  await user.click(screen.getByText("Leek"))
  await user.click(screen.getByRole("button", change))
  const quantity = within(
    screen.getByRole("form", change)
  ).getByLabelText<HTMLInputElement>("Quantity")
  expect(document.activeElement).toBe(quantity)
  // Typed the way the household writes numbers.
  expect(quantity.value).toMatch(/^1[.,]2$/)
  await user.clear(quantity)
  await user.keyboard("{Enter}")
  expect(quantity.getAttribute("aria-invalid")).toBe("true")
  expect(done.edit).not.toHaveBeenCalled()
  await user.type(quantity, "2{Enter}")
  expect(done.edit).toHaveBeenLastCalledWith({
    name: "Leek",
    change: { type: "correct", amount: { quantity: 2, unit: "kg" } },
  })
  await waitFor(() => expect(screen.queryByRole("form", change)).toBeNull())
  expect(document.activeElement).toBe(
    screen.getByText("Leek").closest("summary")
  )

  update([
    item({
      name: "Leek",
      amounts: [{ quantity: 2, unit: "kg" }],
      calculated: { amounts: [{ quantity: 300, unit: "g" }], vague: false },
    }),
  ])
  expect(screen.getByText(/^Calculated: 300/)).toBeTruthy()
  await user.click(
    screen.getByRole("button", { name: "Use the calculated quantity: Leek" })
  )
  expect(done.edit).toHaveBeenLastCalledWith({
    name: "Leek",
    change: { type: "correct", amount: null },
  })
})

it("removes an ingredient, and puts it back", async () => {
  const user = userEvent.setup()
  const { done, update } = show([item({ name: "Leek" })])
  await user.click(screen.getByText("Leek"))
  await user.click(
    screen.getByRole("button", { name: "Remove from the list: Leek" })
  )
  expect(done.edit).toHaveBeenLastCalledWith({
    name: "Leek",
    change: { type: "remove" },
  })
  update([item({ name: "Leek", isRemoved: true })])
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(screen.getByRole("heading", { name: "Removed" })).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(done.edit).toHaveBeenLastCalledWith({
    name: "Leek",
    change: { type: "restore" },
  })
  await user.click(screen.getByRole("button", { name: "Put back: Leek" }))
  expect(done.edit).toHaveBeenCalledTimes(3)
})

it("ends the shopping, after saying what is left", async () => {
  const user = userEvent.setup()
  const { done } = show([
    item({ name: "Leek", isChecked: true }),
    item({ name: "Oil" }),
    item({ name: "Salt", staple: true, toCheck: true }),
    item({ name: "Flour", isRemoved: true }),
  ])
  const open = () =>
    user.click(screen.getByRole("button", { name: "Shopping is done" }))
  await open()
  expect(screen.getByText(/The unchecked item will stay to buy/)).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Cancel" }))
  expect(done.finish).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())

  await user.click(screen.getByRole("checkbox", { name: "Got it: Oil" }))
  done.refresh.mockImplementation(async () => {})
  await open()
  done.finish.mockRejectedValueOnce(new Error("offline"))
  const finish = screen.getByRole("button", { name: "Finish" })
  await user.click(finish)
  await waitFor(() =>
    expect(screen.getByRole("alertdialog").textContent).toContain("failed")
  )
  await user.click(finish)
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(done.finish).toHaveBeenCalledTimes(2)
  expect(screen.getByRole("status").textContent).toBe(
    "Shopping is done. Put it away from the pantry."
  )
})

it("does not take the keyboard back from someone who moved on", async () => {
  const user = userEvent.setup()
  const done = actions()
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[item({ name: "Salt", staple: true, toCheck: true })]}
    />
  )
  let answer = () => {}
  done.setToBuy.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        answer = resolve
      })
  )
  await user.click(screen.getByRole("button", { name: "Buy: Salt" }))
  const quantity = screen.getByLabelText("Quantity")
  await user.click(quantity)
  answer()
  await waitFor(() => expect(done.refresh).toHaveBeenCalled())
  await user.keyboard("2")
  expect(document.activeElement).toBe(quantity)
})

it("asks what is at home, one item at a time", async () => {
  const user = userEvent.setup()
  const done = actions()
  const asked = (name: string) => item({ name, askedFor: `for ${name}` })
  const list = (...items: ShoppingItem[]) => (
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[item({ name: "Known" }), ...items]}
    />
  )
  const { rerender } = render(
    list(asked("Leek"), asked("Rice"), { ...asked("Taken"), isChecked: true })
  )
  const card = screen.getByRole("region", { name: "Do you have any at home?" })
  expect(within(card).getByText("2 items")).toBeTruthy()
  expect(within(card).getByText("Leek")).toBeTruthy()
  expect(screen.getAllByText("unverified")).toHaveLength(2)

  // Put off, it comes back after the others.
  const later = within(card).getByRole("button", { name: "Later" })
  await user.click(later)
  expect(within(card).getByText("Rice")).toBeTruthy()
  await user.click(later)
  expect(within(card).getByText("Leek")).toBeTruthy()

  await user.click(
    within(card).getByRole("button", { name: "Not enough: Leek" })
  )
  expect(done.answer).toHaveBeenCalledWith({
    name: "Leek",
    answer: "not_enough",
    askedFor: "for Leek",
  })
  rerender(list(asked("Rice")))
  // The same button, for the next one.
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Not enough: Rice"
  )
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull()
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(done.undoAnswer).toHaveBeenCalledWith("Leek")
  rerender(list())
  expect(screen.queryByRole("region", { name: /^Do you/ })).toBeNull()
})

it("lets someone buy what they said they had", async () => {
  const user = userEvent.setup()
  const done = actions()
  render(
    <ShoppingList
      suggestions={[]}
      restock={[]}
      format={format}
      actions={done}
      items={[
        item({ name: "Leek", amounts: [], answer: "have" }),
        // Some is still bought, for something else.
        item({ name: "Rice", answer: "have" }),
      ]}
    />
  )
  for (const name of ["Leek", "Rice"]) {
    await user.click(
      screen.getByRole("button", { name: `Buy: ${name}`, hidden: true })
    )
    expect(done.undoAnswer).toHaveBeenLastCalledWith(name)
  }
})

it("suggests what is running out, to add or not", async () => {
  const user = userEvent.setup()
  const calls = actions()
  render(
    <ShoppingList
      suggestions={[]}
      restock={["Coffee", "Rice"]}
      format={format}
      actions={calls}
      items={[]}
    />
  )
  const low = within(screen.getByRole("region", { name: "Running out" }))
  await user.click(low.getByRole("button", { name: "Add: Coffee" }))
  expect(calls.answerRestock).toHaveBeenLastCalledWith({
    name: "Coffee",
    buy: true,
  })
  expect(screen.getByRole("status").textContent).toContain("Coffee")
  await user.click(low.getByRole("button", { name: "Ignore: Rice" }))
  expect(calls.answerRestock).toHaveBeenLastCalledWith({
    name: "Rice",
    buy: false,
  })
})

// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type { Restock, StockItem } from "@/pantry/pantry.schema"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { Pantry } from "./pantry"
import type { ReadDate } from "./use-by"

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
  useBy: null,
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
let readDate: ReadDate | null = null
let restock: Restock[] = []
const pantryOf = (items: StockItem[]) => (
  <Pantry
    items={items}
    names={["Rice"]}
    toPutAway={waiting}
    restock={restock}
    today="2026-12-30"
    readDate={readDate}
    format={createFormatter("en", { region: "FR", currency: "EUR" })}
    actions={actions}
  />
)
const show = (...items: StockItem[]) => render(pantryOf(items))
const button = (name: string) => screen.getByRole("button", { name })
const adding = () => within(screen.getByRole("form", { name: "Add a product" }))

beforeEach(() => {
  waiting = 0
  readDate = null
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

it("never shows an estimate as certain, nor an unknown date as safe", () => {
  show(
    item("Chicken", { useBy: { source: "unknown" } }),
    item("Ham", { useBy: { source: "entered", day: "2027-01-02" } }),
    item("Trout", { useBy: { source: "entered", day: "2026-12-29" } }),
    item("Eggs", { useBy: { source: "estimated", day: "2026-12-30" } }),
    item("Butter", { useBy: { source: "estimated", day: "2026-12-29" } }),
    item("Rice")
  )
  const cupboards = screen.getByRole("region", { name: "Cupboards" })
  const rows = within(cupboards).getAllByRole("listitem")
  const texts = rows.map((row) => row.textContent)
  expect(texts[0]).toContain("Unknown date")
  expect(texts[1]).toMatch(/Use by .*2027/)
  expect(texts[2]).toContain("Date passed: ")
  // Still good on the day itself.
  expect(texts[3]).toContain("Estimate: around ")
  expect(texts[4]).toContain("Estimate passed: around ")
  expect(texts[5]).not.toMatch(/date/i)
})

it("enters a date in two taps, and undoes it", async () => {
  const user = userEvent.setup()
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await user.click(button("Enter the date: Chicken"))
  await user.click(screen.getByRole("button", { name: /\b2 January 2027/ }))
  expect(actions.change).toHaveBeenCalledExactlyOnceWith({
    id: "Chicken",
    change: { type: "date", useBy: "2027-01-02" },
  })
  expect(await screen.findByText("Date saved: Chicken")).toBeTruthy()
  expect(screen.queryByRole("form", { name: /^Date on/ })).toBeNull()
  await user.click(button("Undo"))
  expect(actions.undo).toHaveBeenCalledWith(2)
})

it("takes a date further away, refuses a wrong one, and removes it", async () => {
  const user = userEvent.setup()
  show(item("Ham", { useBy: { source: "entered", day: "2027-01-02" } }))
  await user.click(button("Change the date: Ham"))
  const form = within(screen.getByRole("form", { name: /^Date on/ }))
  const field = form.getByLabelText("Another date")
  await user.clear(field)
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(form.getByText("Enter a valid date.")).toBeTruthy()
  expect(document.activeElement).toBe(field)
  expect(actions.change).not.toHaveBeenCalled()
  await user.type(field, "2027-03-15")
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(actions.change).toHaveBeenLastCalledWith({
    id: "Ham",
    change: { type: "date", useBy: "2027-03-15" },
  })
  await user.click(button("Change the date: Ham"))
  await user.click(button("Remove the date"))
  expect(actions.change).toHaveBeenLastCalledWith({
    id: "Ham",
    change: { type: "date", useBy: null },
  })
})

it("keeps the question open when the date was not saved", async () => {
  const user = userEvent.setup()
  actions.change.mockRejectedValue(new Error("offline"))
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await user.click(button("Enter the date: Chicken"))
  await user.click(screen.getByRole("button", { name: /30 December 2026/ }))
  expect(screen.getByRole("alert").textContent).not.toBe("")
  expect(screen.getByRole("form", { name: /^Date on/ })).toBeTruthy()
})

it("offers a date for what keeps for long only once it is opened", async () => {
  const user = userEvent.setup()
  show(item("Rice"))
  expect(screen.queryByRole("button", { name: /the date/ })).toBeNull()
  await user.click(screen.getByRole("button", { name: /^Rice/ }))
  expect(screen.getByText("No date")).toBeTruthy()
  expect(button("Enter the date: Rice")).toBeTruthy()
})

const photo = new File(["x"], "date.jpg", { type: "image/jpeg" })
async function takePhoto(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button("Enter the date: Chicken"))
  const picker = document.querySelector<HTMLInputElement>("input[type=file]")
  if (!picker) throw new Error("No file field")
  await user.upload(picker, photo)
}

it("offers a photo only with an AI that reads them", async () => {
  const user = userEvent.setup()
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await user.click(button("Enter the date: Chicken"))
  expect(screen.queryByRole("button", { name: /photo/ })).toBeNull()
  expect(document.querySelector("input[type=file]")).toBeNull()
})

it("proposes the date of a photo, and saves it only when told to", async () => {
  const user = userEvent.setup()
  readDate = vi.fn<ReadDate>().mockResolvedValue({
    status: "read",
    day: "2027-01-05",
    printed: "Use by 05/01/27",
  })
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await takePhoto(user)
  expect(await screen.findByText(/Use by 05\/01\/27/)).toBeTruthy()
  const field = screen.getByLabelText<HTMLInputElement>("Another date")
  expect(field.value).toBe("2027-01-05")
  expect(document.activeElement).toBe(field)
  // What was read is said with the field.
  const note = document.getElementById(
    field.getAttribute("aria-describedby") ?? ""
  )
  expect(note?.textContent).toContain("Use by 05/01/27")
  expect(actions.change).not.toHaveBeenCalled()
  const form = within(screen.getByRole("form", { name: /^Date on/ }))
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(actions.change).toHaveBeenCalledExactlyOnceWith({
    id: "Chicken",
    change: { type: "date", useBy: "2027-01-05" },
  })
})

it.each([
  ["no date", { status: "none" }, /cannot be read/],
  ["an AI failure", { status: "failed", error: "RATE_LIMITED" }, /./],
  ["a network failure", null, /could not be read/],
] as const)(
  "says so after %s, and proposes nothing",
  async (_, answer, text) => {
    const user = userEvent.setup()
    const read = vi.fn<ReadDate>()
    readDate = answer
      ? read.mockResolvedValue(answer)
      : read.mockRejectedValue(new Error("offline"))
    show(item("Chicken", { useBy: { source: "unknown" } }))
    await takePhoto(user)
    const form = within(screen.getByRole("form", { name: /^Date on/ }))
    await vi.waitFor(() =>
      expect(form.getByRole("status").textContent).toMatch(text)
    )
    expect(screen.getByLabelText<HTMLInputElement>("Another date").value).toBe(
      ""
    )
    expect(
      button("Read the date from a photo").getAttribute("aria-disabled")
    ).not.toBe("true")
  }
)

it("forgets a photo whose date comes too late", async () => {
  const user = userEvent.setup()
  let finish: Parameters<ConstructorParameters<typeof Promise>[0]>[0] = () => {}
  const read = vi.fn<ReadDate>(
    () =>
      new Promise((resolve) => {
        finish = resolve as typeof finish
      })
  )
  readDate = read
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await takePhoto(user)
  expect(button("Reading the date…")).toBeTruthy()
  const form = within(screen.getByRole("form", { name: /^Date on/ }))
  await user.click(form.getByRole("button", { name: "Cancel" }))
  expect(read.mock.calls[0]?.[1].aborted).toBe(true)
  await user.click(button("Enter the date: Chicken"))
  finish({ status: "read", day: "2027-01-05", printed: "05/01/27" })
  await new Promise((resolve) => setTimeout(resolve))
  expect(screen.getByLabelText<HTMLInputElement>("Another date").value).toBe("")
  expect(screen.queryByText(/05\/01\/27/)).toBeNull()
})

it("shows what to use soon, without hiding unknown dates", () => {
  const passed = { source: "estimated", day: "2026-12-29" } as const
  const { rerender } = show(
    item("Chicken", { location: "fridge", useBy: { source: "unknown" } }),
    item("Butter", { location: "fridge", useBy: passed })
  )
  const soon = screen.getByRole("region", { name: "Use soon" })
  expect(within(soon).getAllByRole("listitem")).toHaveLength(1)
  expect(soon.textContent).toContain("Estimate passed: around ")
  expect(soon.textContent).toContain("The date of another product is unknown")
  rerender(<div />)
  show(item("Chicken", { useBy: { source: "unknown" } }))
  expect(screen.queryByRole("region", { name: "Use soon" })).toBeNull()
})

it("follows a date undone while its question is open", async () => {
  const user = userEvent.setup()
  const ham = (day: string) =>
    item("Ham", { useBy: { source: "entered", day } })
  const { rerender } = show(ham("2027-01-05"))
  await user.click(button("Change the date: Ham"))
  rerender(pantryOf([ham("2027-01-02")]))
  expect(screen.getByLabelText<HTMLInputElement>("Another date").value).toBe(
    "2027-01-02"
  )
})

it("takes back an error once the photo gives a date", async () => {
  const user = userEvent.setup()
  let finish: (answer: Awaited<ReturnType<ReadDate>>) => void = () => {}
  readDate = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  show(item("Chicken", { useBy: { source: "unknown" } }))
  await takePhoto(user)
  const form = within(screen.getByRole("form", { name: /^Date on/ }))
  await user.click(form.getByRole("button", { name: "Save" }))
  expect(form.getByText("Enter a valid date.")).toBeTruthy()
  finish({ status: "read", day: "2027-01-05", printed: "05/01/27" })
  expect(await form.findByText(/05\/01\/27/)).toBeTruthy()
  expect(form.queryByText("Enter a valid date.")).toBeNull()
})

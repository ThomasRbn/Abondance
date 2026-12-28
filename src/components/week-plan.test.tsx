// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type {
  CookMeal,
  CookResult,
  MealResult,
  PlannedMeal,
  UncookResult,
  Week,
} from "@/meals/meals.schema"
import { addDays } from "@/meals/week"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { AddToWeek } from "./add-to-week"
import { WeekPlan } from "./week-plan"

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    params: _,
    ...props
  }: {
    to: string
    search?: object
    params?: object
  }) => <a href={`${to}${JSON.stringify(search ?? {})}`} {...props} />,
}))

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const meal = (changes: Partial<PlannedMeal> = {}): PlannedMeal => ({
  id: "a",
  recipeId: "soup",
  date: "2026-12-15",
  servings: 2,
  isShopped: false,
  used: null,
  title: "Soup",
  photoId: null,
  ...changes,
})
const weekOf = (meals: PlannedMeal[]): Week => ({
  day: "2026-12-16",
  name: "Dec 14 – 20",
  days: Array.from({ length: 14 }, (_, index) => {
    const date = addDays("2026-12-14", index)
    return { date, name: `Day ${date.slice(8)}` }
  }),
  meals,
})
const ok: MealResult = { ok: true, id: "a" }

function show(meals: PlannedMeal[], result: MealResult = ok) {
  const actions = {
    add: vi.fn(async () => result),
    update: vi.fn(async () => result),
    remove: vi.fn(async (_: string) => {}),
    cook: vi.fn(async (_: CookMeal): Promise<CookResult> => ({ ok: true })),
    uncook: vi.fn(
      async (_: string, __?: string | null): Promise<UncookResult> => ({
        ok: true,
        isComplete: true,
      })
    ),
    refresh: vi.fn(async () => {}),
  }
  render(
    <WeekPlan
      week={weekOf(meals)}
      today="2026-12-16"
      format={createFormatter("en", { region: "FR", currency: "EUR" })}
      actions={actions}
    />
  )
  return { user: userEvent.setup(), ...actions }
}
const button = (name: string) => screen.getByRole("button", { name })
const section = (name: RegExp) => screen.getByRole("region", { name })

describe("WeekPlan", () => {
  it("puts each meal in its day", () => {
    show([meal(), meal({ id: "b", title: "Cake", date: null })])
    expect(within(section(/Day 15/)).getByText("Soup")).toBeTruthy()
    expect(within(section(/No date/)).getByText("Cake")).toBeTruthy()
    expect(screen.getAllByRole("region")).toHaveLength(8)
    expect(section(/Day 16/).textContent).toContain("Today")
    expect(section(/Day 15/).textContent).not.toContain("Today")
  })

  it("cooks a meal with one tap, and undoes it", async () => {
    const { user, cook, uncook } = show([
      meal({ date: null }),
      meal({ id: "b", title: "Cake", date: "2026-12-17" }),
    ])
    // Not before its day.
    expect(
      screen.queryByRole("button", { name: "I cooked it: Cake" })
    ).toBeNull()
    await user.click(button("I cooked it: Soup"))
    expect(cook).toHaveBeenCalledExactlyOnceWith({ id: "a" })
    expect(screen.getByText("Cooked: Soup")).toBeTruthy()
    await user.click(button("Undo"))
    // Back where it was.
    expect(uncook).toHaveBeenCalledExactlyOnceWith("a", null)
    expect(screen.getByText("To cook: Soup")).toBeTruthy()
  })

  it("corrects what a cooked meal used", async () => {
    const used = [
      { name: "Flour", quantity: 200, unit: "g" as const },
      { name: "Egg", quantity: 3, unit: null },
      { name: "Milk", quantity: 0, unit: "ml" as const },
    ]
    const { user, cook } = show([meal({ used, isShopped: true })])
    expect(screen.getByText(/· cooked$/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^I cooked/ })).toBeNull()
    await user.click(button("Change the meal: Soup"))
    await user.click(button("One serving more"))
    const field = (name: string) =>
      screen.getByLabelText<HTMLInputElement>(name)
    expect(field("Flour").value).toBe("300")
    expect(field("Egg").value).toBe("4,5")
    expect(field("Milk").value).toBe("0")
    await user.clear(field("Egg"))
    await user.click(button("Save"))
    expect(cook).not.toHaveBeenCalled()
    expect(field("Egg").getAttribute("aria-invalid")).toBe("true")
    await user.type(field("Egg"), "0")
    await user.click(button("Save"))
    expect(cook).toHaveBeenCalledExactlyOnceWith({
      id: "a",
      servings: 3,
      used: [
        { ...used[0], quantity: 300 },
        { ...used[1], quantity: 0 },
        used[2],
      ],
    })
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("says when the pantry changed too much", async () => {
    const { user, cook, uncook } = show([meal({ used: [] })])
    cook.mockResolvedValueOnce({ ok: false, error: "STOCK_CHANGED" })
    await user.click(button("Change the meal: Soup"))
    await user.click(button("Save"))
    expect(screen.getByText(/^The pantry has changed/)).toBeTruthy()
    uncook.mockResolvedValueOnce({ ok: true, isComplete: false })
    await user.click(button("Change the meal: Soup"))
    await user.click(button("Not cooked"))
    expect(uncook).toHaveBeenCalledExactlyOnceWith("a", undefined)
    expect(screen.getByText(/check what is left/)).toBeTruthy()
  })

  it("moves a meal and changes its servings", async () => {
    const { user, update, refresh } = show([meal()])
    await user.click(button("Change the meal: Soup"))
    await user.selectOptions(screen.getByLabelText("Day"), "Day 22")
    await user.click(button("One serving more"))
    await user.click(button("One serving more"))
    await user.click(button("Save"))
    expect(update).toHaveBeenCalledExactlyOnceWith({
      id: "a",
      date: "2026-12-22",
      servings: 4,
    })
    expect(refresh).toHaveBeenCalledOnce()
    // It left the screen: say where it went.
    expect(screen.getByRole("status").textContent).toBe("Soup: Day 22")
    expect(document.activeElement).toBe(screen.getByRole("status"))
    expect(screen.queryByLabelText("Day")).toBeNull()
  })

  it("takes the day off a meal", async () => {
    const { user, update } = show([meal()])
    await user.click(button("Change the meal: Soup"))
    await user.selectOptions(screen.getByLabelText("Day"), "No date")
    await user.click(button("Save"))
    expect(update).toHaveBeenCalledWith({ id: "a", date: null, servings: 2 })
  })

  it("removes a meal, and puts it back", async () => {
    const { user, remove, add } = show([meal({ servings: 5, isShopped: true })])
    await user.click(button("Change the meal: Soup"))
    await user.click(button("Remove"))
    expect(remove).toHaveBeenCalledExactlyOnceWith("a")
    await user.click(button("Undo"))
    expect(add).toHaveBeenCalledExactlyOnceWith({
      recipeId: "soup",
      date: "2026-12-15",
      servings: 5,
      isShopped: true,
    })
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("shows the week as it is when someone else removed the meal", async () => {
    const { user, refresh } = show([meal()], {
      ok: false,
      error: "MEAL_GONE",
    })
    await user.click(button("Change the meal: Soup"))
    await user.click(button("Save"))
    expect(screen.getByRole("status").textContent).toContain("no longer exists")
    expect(refresh).toHaveBeenCalledOnce()
  })

  it("keeps what was chosen when saving fails", async () => {
    const { user, update } = show([meal()])
    update.mockRejectedValueOnce(new Error("offline"))
    await user.click(button("Change the meal: Soup"))
    await user.selectOptions(screen.getByLabelText("Day"), "Day 18")
    await user.click(button("Save"))
    expect(screen.getByRole("status").textContent).toContain("failed")
    expect(screen.getByLabelText<HTMLSelectElement>("Day").value).toBe(
      "2026-12-18"
    )
    await user.click(button("Save"))
    expect(update).toHaveBeenCalledTimes(2)
  })

  it("leads to the recipes, to add a meal or replace one", async () => {
    const { user } = show([meal()])
    const href = (name: string) =>
      screen.getByRole("link", { name }).getAttribute("href")
    expect(href("Add a meal: Day 17")).toBe(
      '/week/add{"week":"2026-12-16","date":"2026-12-17"}'
    )
    expect(href("Add a meal: No date")).toBe('/week/add{"week":"2026-12-16"}')
    await user.click(button("Change the meal: Soup"))
    expect(href("Replace")).toBe('/week/add{"week":"2026-12-16","replace":"a"}')
  })
})

describe("AddToWeek", () => {
  it("adds in one tap, once, and can undo it", async () => {
    const user = userEvent.setup()
    let finish = (_: MealResult) => {}
    const add = vi.fn(
      () =>
        new Promise<MealResult>((resolve) => {
          finish = resolve
        })
    )
    const remove = vi.fn(async (_: string) => {})
    render(<AddToWeek add={add} remove={remove} />)
    await user.click(button("Add to week"))
    await user.click(button("Add to week"))
    expect(add).toHaveBeenCalledTimes(1)
    finish(ok)
    await user.click(await screen.findByRole("button", { name: "Undo" }))
    expect(remove).toHaveBeenCalledExactlyOnceWith("a")
    await waitFor(() =>
      expect(document.activeElement).toBe(button("Add to week"))
    )
  })

  it("says when it failed", async () => {
    const user = userEvent.setup()
    const add = vi.fn(async (): Promise<MealResult> => {
      throw new Error("offline")
    })
    render(<AddToWeek add={add} remove={async () => {}} />)
    await user.click(button("Add to week"))
    expect(screen.getByRole("alert").textContent).toContain("failed")
    expect(button("Add to week").getAttribute("aria-disabled")).toBe("false")
  })
})

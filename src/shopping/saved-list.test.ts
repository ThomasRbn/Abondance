// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest"
import { amountKey, type ShoppingItem } from "./list"
import type { ShoppingData } from "./shopping.functions"

const server = vi.hoisted(() => ({ sync: vi.fn() }))
vi.mock("./shopping.functions", () => ({ syncShoppingFn: server.sync }))

/** As after the phone closed the app. */
async function open() {
  vi.resetModules()
  const module = await import("./saved-list")
  const { renderHook } = await import("@testing-library/react")
  const { result, rerender } = renderHook(() => module.useSavedList())
  const saved = () => {
    rerender()
    return result.current
  }
  return { ...module, saved }
}

const item = (name: string, quantity = 1): ShoppingItem => ({
  key: name,
  ingredientId: null,
  name,
  aisle: "produce",
  staple: false,
  toCheck: false,
  amounts: [{ quantity, unit: "kg" }],
  calculated: null,
  isRemoved: false,
  isChecked: false,
  askedFor: null,
  answer: null,
  fromStock: [],
  vague: false,
  uses: [{ mealId: "m", recipeId: "r", title: "Pie", quantity, unit: "kg" }],
  extras: [],
})
const list = (readAt: number, ...items: ShoppingItem[]): ShoppingData => ({
  day: "2026-12-19",
  readAt,
  suggestions: [],
  restock: [],
  items,
})
const sent = () =>
  server.sync.mock.calls.map(([{ data }]) =>
    data.checks.map((check: { name: string; checkedFor: string | null }) => [
      check.name,
      check.checkedFor !== null,
    ])
  )

beforeEach(() => {
  localStorage.clear()
  server.sync.mockReset()
})

it("keeps the list and the checks when the app is closed offline", async () => {
  server.sync.mockRejectedValue(new TypeError("Failed to fetch"))
  const before = await open()
  before.saveList(list(1, item("Leek"), item("Oil")))
  before.saveCheck(item("Leek"), true)
  expect(await before.syncList()).toBe("offline")

  const after = await open()
  const { list: kept, checks } = after.saved()
  expect(kept).toEqual(list(1, item("Leek"), item("Oil")))
  expect(
    after.withChecks(kept?.items ?? [], checks).map((item) => item.isChecked)
  ).toEqual([true, false])

  server.sync.mockReset()
  server.sync.mockResolvedValue(list(2, { ...item("Leek"), isChecked: true }))
  expect(await after.syncList()).toBe("done")
  expect(sent()).toEqual([[["Leek", true]]])
  expect(after.hasChecks()).toBe(false)
  expect(after.saved().list?.readAt).toBe(2)
})

it("sends what is tapped while a request is on its way", async () => {
  const { saveCheck, syncList, hasChecks } = await open()
  let answer = (_: ShoppingData) => {}
  server.sync.mockImplementationOnce(
    () => new Promise((resolve) => (answer = resolve))
  )
  saveCheck(item("Leek"), true)
  const first = syncList()
  await vi.waitFor(() => expect(server.sync).toHaveBeenCalledTimes(1))
  saveCheck(item("Leek"), false)
  const second = syncList()
  saveCheck(item("Oil"), true)
  expect(syncList()).toBe(second)
  server.sync.mockResolvedValueOnce(list(3))
  answer(list(2))
  await first
  expect(hasChecks()).toBe(true)
  await second
  expect(sent()).toEqual([
    [["Leek", true]],
    [
      ["Leek", false],
      ["Oil", true],
    ],
  ])
  expect(hasChecks()).toBe(false)
})

it("keeps the checks of someone whose session ended", async () => {
  server.sync.mockResolvedValue(null)
  const { saveCheck, syncList, hasChecks } = await open()
  saveCheck(item("Leek"), true)
  expect(await syncList()).toBe("signed-out")
  expect(hasChecks()).toBe(true)
})

it("checks off over plain HTTP, where randomUUID is missing", async () => {
  vi.stubGlobal("crypto", { randomUUID: undefined })
  try {
    const { saveCheck, saved } = await open()
    saveCheck(item("Leek"), true)
    const first = saved().checks.Leek?.id
    saveCheck(item("Leek"), true)
    expect(first).toBeTruthy()
    expect(saved().checks.Leek?.id).not.toBe(first)
  } finally {
    vi.unstubAllGlobals()
  }
})

it("never goes back to an older list", async () => {
  const { saveList, saved } = await open()
  saveList(list(2, item("Leek")))
  saveList(list(1))
  expect(saved().list?.items).toHaveLength(1)
})

it("does not show a check for another amount", async () => {
  const { withChecks } = await open()
  const checks = {
    Leek: { id: "1", name: "Leek", checkedFor: amountKey(item("Leek", 1)) },
  }
  expect(withChecks([item("Leek", 2)], checks)[0]?.isChecked).toBe(false)
})

it("ignores what it cannot read, and forgets on request", async () => {
  localStorage.setItem("abondance.shopping.list", '{"items":[{}]}')
  localStorage.setItem("abondance.shopping.checks", "{")
  const { saved, saveCheck, forgetList } = await open()
  expect(saved()).toEqual({ list: null, checks: {}, isOffline: false })
  saveCheck(item("Leek"), true)
  await forgetList()
  expect(JSON.stringify({ ...localStorage })).not.toContain("Leek")
})

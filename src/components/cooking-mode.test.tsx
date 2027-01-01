// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { RecipeStep } from "@/recipes/recipes.schema"
import { formatCountdown } from "@/recipes/use-timers"
import { CookingMode } from "./cooking-mode"

let blocker: { shouldBlockFn: () => boolean; enableBeforeUnload: () => boolean }

vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: typeof blocker) => {
    blocker = options
  },
  Link: ({ children }: { children: React.ReactNode }) => (
    <a href="/recipe">{children}</a>
  ),
}))

const step = (text: string, change: Partial<RecipeStep> = {}): RecipeStep => ({
  text,
  appliance: null,
  temperature: null,
  speed: null,
  duration: null,
  program: null,
  ...change,
})
const cook = vi.fn<(servings: number) => Promise<void>>()
const undo = vi.fn<() => Promise<boolean>>()
const release = vi.fn(async () => {})
const request = vi.fn(async () => ({ release }))
const show = () =>
  render(
    <CookingMode
      recipe={{
        id: "1",
        title: "Soup",
        servings: 2,
        ingredients: [{ name: "Leeks", quantity: 300, unit: "g" }],
        steps: [
          step("Slice the leeks."),
          step("Cook.", { temperature: 100, duration: 90 }),
          step("Blend.", { duration: 3600 }),
        ],
      }}
      initialServings={4}
      format={createFormatter("en", { region: "FR", currency: "EUR" })}
      cook={cook}
      undo={undo}
    />
  )
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))
const pass = (seconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(seconds * 1000))

beforeEach(() => {
  vi.useFakeTimers()
  overwriteGetLocale(() => "en")
  window.scrollTo = vi.fn()
  cook.mockReset().mockResolvedValue(undefined)
  undo.mockReset().mockResolvedValue(true)
  request.mockClear()
  release.mockClear()
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("shows the ingredients for the planned servings, then each step", () => {
  show()
  expect(screen.getByText(/^600/)).toBeTruthy()
  expect(button("Previous").getAttribute("aria-disabled")).toBe("true")
  click("Next")
  expect(screen.getByText("Slice the leeks.")).toBeTruthy()
  const title = screen.getByRole("heading", { name: "Step 1 of 3" })
  expect(document.activeElement).toBe(title)
  expect(screen.queryByText("Leeks")).toBeNull()
  click("Next")
  expect(screen.queryByText("Slice the leeks.")).toBeNull()
  const settings = screen.getByRole("list", { name: "Appliance settings" })
  expect(settings.textContent).toMatch(/100/)
  click("Previous")
  expect(screen.getByText("Slice the leeks.")).toBeTruthy()
})

it("keeps timers running on other steps, and says when they end", async () => {
  show()
  click("Next")
  expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull()
  click("Next")
  click(/^Start the timer/)
  expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull()
  click("Next")
  click(/^Start the timer/)
  const timers = screen.getByRole("list", { name: "Timers" })
  await pass(30)
  expect(timers.textContent).toContain("1:00")
  expect(timers.textContent).toContain("59:30")
  await pass(59)
  expect(screen.queryByText("Time is up")).toBeNull()
  await pass(1)
  expect(screen.getByText("Time is up")).toBeTruthy()
  // It leads to its step.
  click(/^Step 2/)
  expect(screen.getByText("Cook.")).toBeTruthy()
  click("Stop the timer of step 2")
  expect(screen.queryByText("Time is up")).toBeNull()
  expect(within(timers).getAllByRole("listitem")).toHaveLength(1)
  expect(button(/^Start the timer/)).toBeTruthy()
})

it("asks before leaving only while a timer runs", async () => {
  const confirm = vi.fn(() => false)
  vi.stubGlobal("confirm", confirm)
  show()
  click("Next")
  click("Next")
  expect(blocker.shouldBlockFn()).toBe(false)
  expect(blocker.enableBeforeUnload()).toBe(false)
  click(/^Start the timer/)
  expect(blocker.shouldBlockFn()).toBe(true)
  expect(blocker.enableBeforeUnload()).toBe(true)
  confirm.mockReturnValue(true)
  expect(blocker.shouldBlockFn()).toBe(false)
  confirm.mockClear()
  await pass(90)
  expect(blocker.shouldBlockFn()).toBe(false)
  expect(confirm).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it("is right again after the phone has slept", async () => {
  show()
  click("Next")
  click("Next")
  click(/^Start the timer/)
  vi.setSystemTime(Date.now() + 85_000)
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"))
  })
  expect(screen.getByRole("list", { name: "Timers" }).textContent).toContain(
    "0:05"
  )
})

it("cooks for the chosen servings at the end, and undoes it", async () => {
  show()
  click("One serving more")
  expect(screen.queryByRole("button", { name: "I cooked it" })).toBeNull()
  for (let count = 0; count < 3; count++) click("Next")
  click("I cooked it")
  click("I cooked it")
  await pass(0)
  expect(cook).toHaveBeenCalledExactlyOnceWith(5)
  expect(screen.getByText("Cooked: Soup")).toBeTruthy()
  undo.mockResolvedValue(false)
  click("Undo")
  await pass(0)
  expect(screen.getByText(/check what is left/)).toBeTruthy()
  expect(button("I cooked it").getAttribute("aria-disabled")).not.toBe("true")
})

it("can be tried again when it was not saved", async () => {
  cook.mockRejectedValueOnce(new Error("offline"))
  show()
  for (let count = 0; count < 3; count++) click("Next")
  click("I cooked it")
  await pass(0)
  expect(screen.getByText(/^The action failed/)).toBeTruthy()
  click("I cooked it")
  await pass(0)
  expect(screen.getByText("Cooked: Soup")).toBeTruthy()
  expect(screen.queryByText(/^The action failed/)).toBeNull()
})

it("keeps the screen on until it is left", async () => {
  const { unmount } = show()
  await pass(0)
  expect(request).toHaveBeenCalledExactlyOnceWith("screen")
  // The browser let go of it while the page was hidden.
  document.dispatchEvent(new Event("visibilitychange"))
  await pass(0)
  expect(request).toHaveBeenCalledTimes(2)
  unmount()
  await pass(0)
  expect(release).toHaveBeenCalled()
})

it("works where the screen cannot be kept on", async () => {
  Object.defineProperty(navigator, "wakeLock", {
    value: undefined,
    configurable: true,
  })
  show()
  await pass(0)
  expect(button("Next")).toBeTruthy()
})

it("writes what is left", () => {
  expect([0, 5, 65, 3599, 3600, 86_400].map(formatCountdown)).toEqual([
    "0:00",
    "0:05",
    "1:05",
    "59:59",
    "1:00:00",
    "24:00:00",
  ])
})
